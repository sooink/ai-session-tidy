import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { mkdir, writeFile, rm } from 'fs/promises';
import { join } from 'path';
import { tmpdir, homedir } from 'os';

import { ClaudeCodeScanner } from './claude-code.js';

describe('ClaudeCodeScanner', () => {
  const testBaseDir = join(tmpdir(), 'claudetest' + Date.now());
  const mockProjectsDir = join(testBaseDir, '.claude', 'projects');

  beforeEach(async () => {
    await mkdir(mockProjectsDir, { recursive: true });
  });

  afterEach(async () => {
    await rm(testBaseDir, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  describe('isAvailable', () => {
    it('returns true when projects directory exists', async () => {
      const scanner = new ClaudeCodeScanner(mockProjectsDir);
      expect(await scanner.isAvailable()).toBe(true);
    });

    it('returns false when directory does not exist', async () => {
      const scanner = new ClaudeCodeScanner('/nonexistent/path/12345');
      expect(await scanner.isAvailable()).toBe(false);
    });
  });

  describe('scan', () => {
    it('detects orphaned sessions (original project deleted)', async () => {
      // Create encoded session directory: /deleted/project → -deleted-project
      const sessionDir = join(mockProjectsDir, '-deleted-project');
      await mkdir(sessionDir, { recursive: true });
      await writeFile(join(sessionDir, 'session.json'), '{"test": true}');

      const scanner = new ClaudeCodeScanner(mockProjectsDir);
      const result = await scanner.scan();

      expect(result.sessions).toHaveLength(1);
      expect(result.sessions[0].projectPath).toBe('/deleted/project');
      expect(result.sessions[0].sessionPath).toBe(sessionDir);
      expect(result.sessions[0].toolName).toBe('claude-code');
    });

    it('excludes active projects (original exists)', async () => {
      // Create actually existing directory (path without hyphens)
      const realProjectDir = join(testBaseDir, 'existingproject');
      await mkdir(realProjectDir, { recursive: true });

      // Create session for that path
      const encodedPath = realProjectDir.replace(/\//g, '-');
      const sessionDir = join(mockProjectsDir, encodedPath);
      await mkdir(sessionDir, { recursive: true });
      await writeFile(join(sessionDir, 'session.json'), '{}');

      const scanner = new ClaudeCodeScanner(mockProjectsDir);
      const result = await scanner.scan();

      // Sessions of existing projects are not orphaned
      expect(result.sessions).toHaveLength(0);
    });

    it('calculates session size', async () => {
      const sessionDir = join(mockProjectsDir, '-orphan-project');
      await mkdir(sessionDir, { recursive: true });
      await writeFile(join(sessionDir, 'data1.json'), 'a'.repeat(100));
      await writeFile(join(sessionDir, 'data2.json'), 'b'.repeat(200));

      const scanner = new ClaudeCodeScanner(mockProjectsDir);
      const result = await scanner.scan();

      expect(result.sessions[0].size).toBe(300);
      expect(result.totalSize).toBe(300);
    });

    it('returns last modified time', async () => {
      const sessionDir = join(mockProjectsDir, '-test-project');
      await mkdir(sessionDir, { recursive: true });
      await writeFile(join(sessionDir, 'file.json'), '{}');

      const scanner = new ClaudeCodeScanner(mockProjectsDir);
      const result = await scanner.scan();

      expect(result.sessions[0].lastModified).toBeInstanceOf(Date);
      // Should be within 1 minute since recently created
      const timeDiff = Date.now() - result.sessions[0].lastModified.getTime();
      expect(timeDiff).toBeLessThan(60000);
    });

    it('excludes empty directories from session list', async () => {
      const sessionDir = join(mockProjectsDir, '-empty-project');
      await mkdir(sessionDir, { recursive: true });

      const scanner = new ClaudeCodeScanner(mockProjectsDir);
      const result = await scanner.scan();

      expect(result.sessions).toHaveLength(0);
    });

    it('records scan duration', async () => {
      const scanner = new ClaudeCodeScanner(mockProjectsDir);
      const result = await scanner.scan();

      expect(result.scanDuration).toBeGreaterThanOrEqual(0);
      expect(result.toolName).toBe('claude-code');
    });
  });
});
