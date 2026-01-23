import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { mkdir, writeFile, rm, access } from 'fs/promises';
import { join } from 'path';
import { tmpdir } from 'os';

import { moveToTrash, permanentDelete } from './trash.js';

describe('moveToTrash', () => {
  const testDir = join(tmpdir(), 'trashtest' + Date.now());

  beforeEach(async () => {
    await mkdir(testDir, { recursive: true });
  });

  afterEach(async () => {
    await rm(testDir, { recursive: true, force: true });
  });

  it('moves file to trash', async () => {
    const filePath = join(testDir, 'testfile.txt');
    await writeFile(filePath, 'test content');

    await moveToTrash(filePath);

    // File should no longer exist
    await expect(access(filePath)).rejects.toThrow();
  });

  it('moves directory to trash', async () => {
    const dirPath = join(testDir, 'testdir');
    await mkdir(dirPath);
    await writeFile(join(dirPath, 'file.txt'), 'content');

    await moveToTrash(dirPath);

    // Directory should no longer exist
    await expect(access(dirPath)).rejects.toThrow();
  });

  it('returns false for non-existent path (silent skip)', async () => {
    const nonExistent = join(testDir, 'nonexistent12345');

    const result = await moveToTrash(nonExistent);
    expect(result).toBe(false);
  });

  it('returns true on successful file deletion', async () => {
    const filePath = join(testDir, 'testfile2.txt');
    await writeFile(filePath, 'test content');

    const result = await moveToTrash(filePath);
    expect(result).toBe(true);
  });
});

describe('permanentDelete', () => {
  const testDir = join(tmpdir(), 'delettest' + Date.now());

  beforeEach(async () => {
    await mkdir(testDir, { recursive: true });
  });

  afterEach(async () => {
    await rm(testDir, { recursive: true, force: true });
  });

  it('permanently deletes file', async () => {
    const filePath = join(testDir, 'todelete.txt');
    await writeFile(filePath, 'to be deleted');

    await permanentDelete(filePath);

    await expect(access(filePath)).rejects.toThrow();
  });

  it('permanently deletes directory (recursive)', async () => {
    const dirPath = join(testDir, 'todelete');
    await mkdir(dirPath);
    await writeFile(join(dirPath, 'file.txt'), 'content');

    await permanentDelete(dirPath);

    await expect(access(dirPath)).rejects.toThrow();
  });

  it('returns false for non-existent path (silent skip)', async () => {
    const nonExistent = join(testDir, 'nonexistent12345');

    const result = await permanentDelete(nonExistent);
    expect(result).toBe(false);
  });

  it('returns true on successful file deletion', async () => {
    const filePath = join(testDir, 'todelete2.txt');
    await writeFile(filePath, 'to be deleted');

    const result = await permanentDelete(filePath);
    expect(result).toBe(true);
  });
});
