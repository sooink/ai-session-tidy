import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { mkdir, writeFile, rm, access } from 'fs/promises';
import { join } from 'path';
import { tmpdir } from 'os';

import { Cleaner, CleanResult, CleanOptions } from './cleaner.js';
import type { OrphanedSession } from '../scanners/types.js';

describe('Cleaner', () => {
  const testDir = join(tmpdir(), 'cleanertest' + Date.now());

  beforeEach(async () => {
    await mkdir(testDir, { recursive: true });
  });

  afterEach(async () => {
    await rm(testDir, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  function createSession(
    sessionPath: string,
    size: number = 100
  ): OrphanedSession {
    return {
      toolName: 'claude-code',
      sessionPath,
      projectPath: '/deleted/project',
      size,
      lastModified: new Date(),
    };
  }

  describe('clean', () => {
    it('does not delete in dry-run mode', async () => {
      const sessionDir = join(testDir, 'session1');
      await mkdir(sessionDir);
      await writeFile(join(sessionDir, 'data.json'), 'content');

      const sessions = [createSession(sessionDir)];
      const cleaner = new Cleaner();

      const result = await cleaner.clean(sessions, { dryRun: true });

      // File should still exist
      await expect(access(sessionDir)).resolves.not.toThrow();
      expect(result.deletedCount).toBe(0);
      expect(result.skippedCount).toBe(1);
    });

    it('moves to trash (default)', async () => {
      const sessionDir = join(testDir, 'session2');
      await mkdir(sessionDir);
      await writeFile(join(sessionDir, 'data.json'), 'content');

      const sessions = [createSession(sessionDir, 50)];
      const cleaner = new Cleaner();

      const result = await cleaner.clean(sessions, { dryRun: false });

      // File should be deleted
      await expect(access(sessionDir)).rejects.toThrow();
      expect(result.deletedCount).toBe(1);
      expect(result.totalSizeDeleted).toBe(50);
    });

    it('permanently deletes with --no-trash', async () => {
      const sessionDir = join(testDir, 'session3');
      await mkdir(sessionDir);
      await writeFile(join(sessionDir, 'data.json'), 'content');

      const sessions = [createSession(sessionDir)];
      const cleaner = new Cleaner();

      const result = await cleaner.clean(sessions, {
        dryRun: false,
        useTrash: false,
      });

      await expect(access(sessionDir)).rejects.toThrow();
      expect(result.deletedCount).toBe(1);
    });

    it('returns cleanup statistics', async () => {
      const session1 = join(testDir, 'stat1');
      const session2 = join(testDir, 'stat2');
      await mkdir(session1);
      await mkdir(session2);
      await writeFile(join(session1, 'data.json'), 'a');
      await writeFile(join(session2, 'data.json'), 'b');

      const sessions = [
        createSession(session1, 100),
        createSession(session2, 200),
      ];
      const cleaner = new Cleaner();

      const result = await cleaner.clean(sessions, { dryRun: false });

      expect(result.deletedCount).toBe(2);
      expect(result.totalSizeDeleted).toBe(300);
      expect(result.errors).toHaveLength(0);
    });

    it('handles already deleted paths with alreadyGoneCount', async () => {
      // Non-existent path (already deleted)
      const sessions = [createSession('/nonexistent/path/12345')];
      const cleaner = new Cleaner();

      const result = await cleaner.clean(sessions, { dryRun: false });

      expect(result.deletedCount).toBe(0);
      expect(result.alreadyGoneCount).toBe(1);
      expect(result.errors).toHaveLength(0);
    });

    it('handles empty session list', async () => {
      const cleaner = new Cleaner();
      const result = await cleaner.clean([], { dryRun: false });

      expect(result.deletedCount).toBe(0);
      expect(result.totalSizeDeleted).toBe(0);
    });
  });
});
