import { watch, FSWatcher } from 'chokidar';
import { access } from 'fs/promises';

import { IGNORED_SYSTEM_PATTERNS } from './constants.js';

export interface WatchEvent {
  path: string;
  timestamp: Date;
}

export interface WatcherOptions {
  watchPaths: string[];
  /** Delay before cleanup after deletion detected (allows recovery) */
  delayMs: number;
  /** Debounce time to batch multiple delete events (default: 10 seconds) */
  debounceMs?: number;
  depth?: number;
  /** User-defined paths to ignore */
  ignorePaths?: string[];
  /** Callback to handle batched delete events */
  onDelete: (events: WatchEvent[]) => void;
}

/**
 * Watcher that monitors project folder deletions and invokes cleanup callback
 *
 * ## Event Processing Flow
 *
 * When a folder is deleted, the OS generates individual events for each subfolder:
 * ```
 * rm -rf /project
 *   → unlinkDir: /project/frontend
 *   → unlinkDir: /project/backend
 *   → unlinkDir: /project
 * ```
 *
 * Running scan/cleanup for each event would be inefficient,
 * so we use a two-stage delay mechanism:
 *
 * 1. **Per-path delay (delayMs)**: Provides recovery opportunity (default 5 min)
 *    - If folder is restored during delay, cleanup is cancelled
 *
 * 2. **Debounce (debounceMs)**: Batches multiple events together (default 10 sec)
 *    - After 10 seconds with no new events, batch is executed
 *    - Scan/cleanup runs only once
 *
 * ## Timeline Example
 *
 * ```
 * T+0s:      /project/frontend deletion detected → 5min timer starts
 * T+0.1s:    /project/backend deletion detected → 5min timer starts
 * T+0.2s:    /project deletion detected → 5min timer starts
 * T+5m:      /project/frontend timer complete → add to batch, 10sec debounce starts
 * T+5m0.1s:  /project/backend timer complete → add to batch, debounce reset
 * T+5m0.2s:  /project timer complete → add to batch, debounce reset
 * T+5m10.2s: debounce complete → onDelete([3 events]) → single scan execution
 * ```
 */
export class Watcher {
  private readonly options: WatcherOptions;
  private readonly debounceMs: number;
  private watcher: FSWatcher | null = null;
  /** Per-path delay timers */
  private pendingDeletes: Map<string, NodeJS.Timeout> = new Map();
  /** Events waiting for debounce */
  private batchedEvents: WatchEvent[] = [];
  /** Debounce timer */
  private debounceTimer: NodeJS.Timeout | null = null;
  /** Paths that errored (to avoid duplicate logs) */
  private erroredPaths: Set<string> = new Set();

  constructor(options: WatcherOptions) {
    this.options = options;
    this.debounceMs = options.debounceMs ?? 10000; // default 10 seconds
  }

  start(): void {
    if (this.watcher) return;

    // Combine hardcoded patterns with user-defined ignore paths
    const ignored: (RegExp | string)[] = [...IGNORED_SYSTEM_PATTERNS];
    if (this.options.ignorePaths) {
      ignored.push(...this.options.ignorePaths);
    }

    this.watcher = watch(this.options.watchPaths, {
      ignoreInitial: true,
      persistent: true,
      depth: this.options.depth ?? 3,
      ignored,
    });

    this.watcher.on('unlinkDir', (path) => {
      this.handleDelete(path);
    });

    this.watcher.on('addDir', (path) => {
      this.handleRecovery(path);
    });

    // Handle errors gracefully - log and continue watching
    this.watcher.on('error', (error) => {
      const pathInfo = (error as NodeJS.ErrnoException & { path?: string }).path;
      if (pathInfo && !this.erroredPaths.has(pathInfo)) {
        this.erroredPaths.add(pathInfo);
        console.error(`[watch] Cannot watch: ${pathInfo} (${(error as NodeJS.ErrnoException).code})`);
      }
    });
  }

  stop(): void {
    if (!this.watcher) return;

    this.watcher.close();
    this.watcher = null;

    // Cancel all pending timers
    for (const timeout of this.pendingDeletes.values()) {
      clearTimeout(timeout);
    }
    this.pendingDeletes.clear();

    // Cancel debounce timer
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    this.batchedEvents = [];
  }

  isWatching(): boolean {
    return this.watcher !== null;
  }

  /**
   * Handle folder deletion event
   *
   * Stage 1: Set per-path delay timer
   * - Don't process immediately to allow recovery
   * - Add to batch if still deleted after delay
   */
  private handleDelete(path: string): void {
    // Ignore if already pending (prevent duplicate events)
    if (this.pendingDeletes.has(path)) return;

    const timeout = setTimeout(async () => {
      // Verify path is still deleted after delay
      const stillDeleted = !(await this.pathExists(path));

      if (stillDeleted) {
        // Move to stage 2: add to batch
        this.addToBatch({
          path,
          timestamp: new Date(),
        });
      }

      this.pendingDeletes.delete(path);
    }, this.options.delayMs);

    this.pendingDeletes.set(path, timeout);
  }

  /**
   * Add event to batch and reset debounce timer
   *
   * Stage 2: Debounce
   * - Reset timer on each new event
   * - Execute batch when no new events for debounce period
   * - This combines multiple subfolder deletions into single cleanup
   */
  private addToBatch(event: WatchEvent): void {
    this.batchedEvents.push(event);

    // Reset debounce timer (extend wait time on new event)
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
    }

    this.debounceTimer = setTimeout(() => {
      this.flushBatch();
    }, this.debounceMs);
  }

  /**
   * Deliver batched events to callback
   * - Scan/cleanup runs only once
   */
  private flushBatch(): void {
    if (this.batchedEvents.length === 0) return;

    const events = [...this.batchedEvents];
    this.batchedEvents = [];
    this.debounceTimer = null;

    this.options.onDelete(events);
  }

  private handleRecovery(path: string): void {
    const timeout = this.pendingDeletes.get(path);

    if (timeout) {
      clearTimeout(timeout);
      this.pendingDeletes.delete(path);
    }
  }

  private async pathExists(path: string): Promise<boolean> {
    try {
      await access(path);
      return true;
    } catch {
      return false;
    }
  }
}
