import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { mkdir, rm, writeFile } from 'fs/promises';
import { join } from 'path';
import { tmpdir } from 'os';

import { Watcher, WatcherOptions, WatchEvent } from './watcher.js';

describe('Watcher', () => {
  const testDir = join(tmpdir(), 'watchertest' + Date.now());

  beforeEach(async () => {
    await mkdir(testDir, { recursive: true });
  });

  afterEach(async () => {
    await rm(testDir, { recursive: true, force: true });
  });

  describe('watch', () => {
    it('detects project folder deletion', async () => {
      const projectDir = join(testDir, 'myproject');
      await mkdir(projectDir);

      const allEvents: WatchEvent[] = [];
      const watcher = new Watcher({
        watchPaths: [testDir],
        delayMs: 50, // Short delay for testing
        debounceMs: 50, // Short debounce for testing
        onDelete: (events) => allEvents.push(...events),
      });

      watcher.start();

      // Wait for watcher initialization
      await new Promise((resolve) => setTimeout(resolve, 100));

      // Delete project
      await rm(projectDir, { recursive: true });

      // Wait for event detection (delay + debounce)
      await new Promise((resolve) => setTimeout(resolve, 300));

      watcher.stop();

      expect(allEvents.length).toBeGreaterThanOrEqual(1);
      expect(allEvents[0].path).toContain('myproject');
    });

    it('executes cleanup after delay', async () => {
      const projectDir = join(testDir, 'delayproject');
      await mkdir(projectDir);

      let cleanupCalled = false;
      const watcher = new Watcher({
        watchPaths: [testDir],
        delayMs: 100,
        debounceMs: 50,
        onDelete: () => {
          cleanupCalled = true;
        },
      });

      watcher.start();

      // Wait for watcher initialization
      await new Promise((resolve) => setTimeout(resolve, 100));

      await rm(projectDir, { recursive: true });

      // Not called before delay
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(cleanupCalled).toBe(false);

      // Called after delay + debounce
      await new Promise((resolve) => setTimeout(resolve, 200));
      expect(cleanupCalled).toBe(true);

      watcher.stop();
    });

    it('cancels cleanup if recovered during delay', async () => {
      const projectDir = join(testDir, 'recoveryproject');
      await mkdir(projectDir);

      let cleanupCalled = false;
      const watcher = new Watcher({
        watchPaths: [testDir],
        delayMs: 200,
        debounceMs: 50,
        onDelete: () => {
          cleanupCalled = true;
        },
      });

      watcher.start();

      // Wait for watcher initialization
      await new Promise((resolve) => setTimeout(resolve, 100));

      // Delete then immediately recover
      await rm(projectDir, { recursive: true });
      await new Promise((resolve) => setTimeout(resolve, 50));
      await mkdir(projectDir);

      // Not called even after delay + debounce
      await new Promise((resolve) => setTimeout(resolve, 300));
      expect(cleanupCalled).toBe(false);

      watcher.stop();
    });

    it('does not detect events after stop', async () => {
      const projectDir = join(testDir, 'stoptest');
      await mkdir(projectDir);

      const allEvents: WatchEvent[] = [];
      const watcher = new Watcher({
        watchPaths: [testDir],
        delayMs: 50,
        debounceMs: 50,
        onDelete: (events) => allEvents.push(...events),
      });

      watcher.start();
      // Wait for watcher initialization then stop
      await new Promise((resolve) => setTimeout(resolve, 100));
      watcher.stop();

      await rm(projectDir, { recursive: true });
      await new Promise((resolve) => setTimeout(resolve, 200));

      expect(allEvents).toHaveLength(0);
    });

    it('debounces multiple folder deletions', async () => {
      const dir1 = join(testDir, 'project1');
      const dir2 = join(testDir, 'project2');
      await mkdir(dir1);
      await mkdir(dir2);

      let callCount = 0;
      let receivedEvents: WatchEvent[] = [];
      const watcher = new Watcher({
        watchPaths: [testDir],
        delayMs: 50,
        debounceMs: 100, // Debounce window
        onDelete: (events) => {
          callCount++;
          receivedEvents = events;
        },
      });

      watcher.start();
      await new Promise((resolve) => setTimeout(resolve, 100));

      // Delete two folders consecutively
      await rm(dir1, { recursive: true });
      await rm(dir2, { recursive: true });

      // Wait for delay + debounce
      await new Promise((resolve) => setTimeout(resolve, 300));

      watcher.stop();

      // Should be called only once
      expect(callCount).toBe(1);
      // Two events delivered as a batch
      expect(receivedEvents.length).toBe(2);
    });
  });

  describe('isWatching', () => {
    it('returns false before start', () => {
      const watcher = new Watcher({
        watchPaths: [testDir],
        delayMs: 100,
        debounceMs: 50,
        onDelete: () => {},
      });

      expect(watcher.isWatching()).toBe(false);
    });

    it('returns true after start', () => {
      const watcher = new Watcher({
        watchPaths: [testDir],
        delayMs: 100,
        debounceMs: 50,
        onDelete: () => {},
      });

      watcher.start();
      expect(watcher.isWatching()).toBe(true);
      watcher.stop();
    });

    it('returns false after stop', () => {
      const watcher = new Watcher({
        watchPaths: [testDir],
        delayMs: 100,
        debounceMs: 50,
        onDelete: () => {},
      });

      watcher.start();
      watcher.stop();
      expect(watcher.isWatching()).toBe(false);
    });
  });
});
