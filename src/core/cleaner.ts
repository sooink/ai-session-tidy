import { readFile, writeFile, mkdir, copyFile } from 'fs/promises';
import { existsSync } from 'fs';
import { join, dirname } from 'path';
import { homedir } from 'os';

import type { OrphanedSession } from '../scanners/types.js';
import { moveToTrash, permanentDelete } from './trash.js';

export interface CleanOptions {
  dryRun: boolean;
  useTrash?: boolean;
}

export interface CleanError {
  sessionPath: string;
  error: Error;
}

export interface CleanCountByType {
  session: number;
  sessionEnv: number;
  todos: number;
  fileHistory: number;
  tasks: number;
}

export interface CleanResult {
  deletedCount: number;
  deletedByType: CleanCountByType;
  skippedCount: number;
  alreadyGoneCount: number;
  configEntriesRemoved: number;
  totalSizeDeleted: number;
  errors: CleanError[];
  backupPath?: string;
}

interface ClaudeConfig {
  projects?: Record<string, unknown>;
  [key: string]: unknown;
}

function getBackupDir(): string {
  return join(homedir(), '.ai-session-tidy', 'backups');
}

export class Cleaner {
  async clean(
    sessions: OrphanedSession[],
    options: CleanOptions
  ): Promise<CleanResult> {
    const result: CleanResult = {
      deletedCount: 0,
      deletedByType: {
        session: 0,
        sessionEnv: 0,
        todos: 0,
        fileHistory: 0,
        tasks: 0,
      },
      skippedCount: 0,
      alreadyGoneCount: 0,
      configEntriesRemoved: 0,
      totalSizeDeleted: 0,
      errors: [],
    };

    const useTrash = options.useTrash ?? true;

    // Separate session folders and config entries
    const folderSessions = sessions.filter((s) => s.type !== 'config');
    const configEntries = sessions.filter((s) => s.type === 'config');

    // 1. Clean session folders/files
    for (const session of folderSessions) {
      if (options.dryRun) {
        result.skippedCount++;
        continue;
      }

      try {
        const deleted = useTrash
          ? await moveToTrash(session.sessionPath)
          : await permanentDelete(session.sessionPath);

        if (deleted) {
          result.deletedCount++;
          result.totalSizeDeleted += session.size;

          // Count by type
          switch (session.type) {
            case 'session-env':
              result.deletedByType.sessionEnv++;
              break;
            case 'todos':
              result.deletedByType.todos++;
              break;
            case 'file-history':
              result.deletedByType.fileHistory++;
              break;
            case 'tasks':
              result.deletedByType.tasks++;
              break;
            default:
              result.deletedByType.session++;
          }
        } else {
          // Already deleted path - not an error
          result.alreadyGoneCount++;
        }
      } catch (error) {
        result.errors.push({
          sessionPath: session.sessionPath,
          error: error instanceof Error ? error : new Error(String(error)),
        });
      }
    }

    // 2. Clean config entries
    if (configEntries.length > 0 && !options.dryRun) {
      try {
        const configResult = await this.cleanConfigEntries(configEntries);
        result.configEntriesRemoved = configResult.removed;
        result.backupPath = configResult.backupPath;
      } catch (error) {
        result.errors.push({
          sessionPath: configEntries[0].sessionPath,
          error: error instanceof Error ? error : new Error(String(error)),
        });
      }
    } else if (options.dryRun) {
      result.skippedCount += configEntries.length;
    }

    return result;
  }

  /**
   * Remove orphaned project entries from ~/.claude.json
   */
  private async cleanConfigEntries(
    entries: OrphanedSession[]
  ): Promise<{ removed: number; backupPath: string }> {
    if (entries.length === 0) {
      return { removed: 0, backupPath: '' };
    }

    const configPath = entries[0].sessionPath;
    const projectPathsToRemove = new Set(entries.map((e) => e.projectPath));

    // Create backup directory
    const backupDir = getBackupDir();
    if (!existsSync(backupDir)) {
      await mkdir(backupDir, { recursive: true });
    }

    // Create backup file (with timestamp)
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backupPath = join(backupDir, `claude.json.${timestamp}.bak`);
    await copyFile(configPath, backupPath);

    // Read config file
    const content = await readFile(configPath, 'utf-8');
    const config: ClaudeConfig = JSON.parse(content);

    if (!config.projects) {
      return { removed: 0, backupPath };
    }

    // Remove orphaned project entries
    let removedCount = 0;
    for (const projectPath of projectPathsToRemove) {
      if (projectPath in config.projects) {
        delete config.projects[projectPath];
        removedCount++;
      }
    }

    // Save modified config
    if (removedCount > 0) {
      await writeFile(configPath, JSON.stringify(config, null, 2), 'utf-8');
    }

    return { removed: removedCount, backupPath };
  }
}
