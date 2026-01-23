import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { mkdir, writeFile, rm } from 'fs/promises';
import { join } from 'path';
import { tmpdir } from 'os';

import { CursorScanner } from './cursor.js';

describe('CursorScanner', () => {
  const testBaseDir = join(tmpdir(), 'cursortest' + Date.now());
  const mockWorkspaceDir = join(testBaseDir, 'workspaceStorage');

  beforeEach(async () => {
    await mkdir(mockWorkspaceDir, { recursive: true });
  });

  afterEach(async () => {
    await rm(testBaseDir, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  describe('isAvailable', () => {
    it('returns true when workspaceStorage directory exists', async () => {
      const scanner = new CursorScanner(mockWorkspaceDir);
      expect(await scanner.isAvailable()).toBe(true);
    });

    it('returns false when directory does not exist', async () => {
      const scanner = new CursorScanner('/nonexistent/path/12345');
      expect(await scanner.isAvailable()).toBe(false);
    });
  });

  describe('scan', () => {
    it('parses project path from workspace.json', async () => {
      const workspaceHash = 'abc123';
      const workspaceDir = join(mockWorkspaceDir, workspaceHash);
      await mkdir(workspaceDir, { recursive: true });

      // Create workspace.json (deleted project path)
      const workspaceJson = {
        folder: 'file:///deleted/project/path',
      };
      await writeFile(
        join(workspaceDir, 'workspace.json'),
        JSON.stringify(workspaceJson)
      );
      // Add other files (for size calculation test)
      await writeFile(join(workspaceDir, 'state.vscdb'), 'database content');

      const scanner = new CursorScanner(mockWorkspaceDir);
      const result = await scanner.scan();

      expect(result.sessions).toHaveLength(1);
      expect(result.sessions[0].projectPath).toBe('/deleted/project/path');
      expect(result.sessions[0].toolName).toBe('cursor');
    });

    it('excludes active projects (original exists)', async () => {
      // Create actually existing directory
      const realProjectDir = join(testBaseDir, 'existingproject');
      await mkdir(realProjectDir, { recursive: true });

      const workspaceHash = 'def456';
      const workspaceDir = join(mockWorkspaceDir, workspaceHash);
      await mkdir(workspaceDir, { recursive: true });

      const workspaceJson = {
        folder: `file://${realProjectDir}`,
      };
      await writeFile(
        join(workspaceDir, 'workspace.json'),
        JSON.stringify(workspaceJson)
      );
      await writeFile(join(workspaceDir, 'state.vscdb'), 'data');

      const scanner = new CursorScanner(mockWorkspaceDir);
      const result = await scanner.scan();

      expect(result.sessions).toHaveLength(0);
    });

    it('ignores directories without workspace.json', async () => {
      const workspaceHash = 'noworkspace';
      const workspaceDir = join(mockWorkspaceDir, workspaceHash);
      await mkdir(workspaceDir, { recursive: true });
      await writeFile(join(workspaceDir, 'other.txt'), 'content');

      const scanner = new CursorScanner(mockWorkspaceDir);
      const result = await scanner.scan();

      expect(result.sessions).toHaveLength(0);
    });

    it('ignores invalid workspace.json', async () => {
      const workspaceHash = 'badjson';
      const workspaceDir = join(mockWorkspaceDir, workspaceHash);
      await mkdir(workspaceDir, { recursive: true });
      await writeFile(join(workspaceDir, 'workspace.json'), 'invalid json{');

      const scanner = new CursorScanner(mockWorkspaceDir);
      const result = await scanner.scan();

      expect(result.sessions).toHaveLength(0);
    });

    it('ignores workspace.json without folder field', async () => {
      const workspaceHash = 'nofolder';
      const workspaceDir = join(mockWorkspaceDir, workspaceHash);
      await mkdir(workspaceDir, { recursive: true });
      await writeFile(
        join(workspaceDir, 'workspace.json'),
        JSON.stringify({ workspace: 'something' })
      );

      const scanner = new CursorScanner(mockWorkspaceDir);
      const result = await scanner.scan();

      expect(result.sessions).toHaveLength(0);
    });

    it('calculates session size and modified time', async () => {
      const workspaceHash = 'sizetest';
      const workspaceDir = join(mockWorkspaceDir, workspaceHash);
      await mkdir(workspaceDir, { recursive: true });

      await writeFile(
        join(workspaceDir, 'workspace.json'),
        JSON.stringify({ folder: 'file:///orphan/project' })
      );
      await writeFile(join(workspaceDir, 'data.db'), 'a'.repeat(1000));

      const scanner = new CursorScanner(mockWorkspaceDir);
      const result = await scanner.scan();

      expect(result.sessions[0].size).toBeGreaterThan(0);
      expect(result.sessions[0].lastModified).toBeInstanceOf(Date);
      expect(result.totalSize).toBe(result.sessions[0].size);
    });
  });
});
