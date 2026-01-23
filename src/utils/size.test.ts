import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { mkdir, writeFile, rm } from 'fs/promises';
import { join } from 'path';
import { tmpdir } from 'os';

import { formatSize, getDirectorySize } from './size.js';

describe('formatSize', () => {
  it('formats bytes (< 1KB)', () => {
    expect(formatSize(0)).toBe('0 B');
    expect(formatSize(500)).toBe('500 B');
    expect(formatSize(1023)).toBe('1023 B');
  });

  it('formats KB (< 1MB)', () => {
    expect(formatSize(1024)).toBe('1.0 KB');
    expect(formatSize(1536)).toBe('1.5 KB');
    expect(formatSize(10240)).toBe('10.0 KB');
  });

  it('formats MB (< 1GB)', () => {
    expect(formatSize(1048576)).toBe('1.0 MB');
    expect(formatSize(1572864)).toBe('1.5 MB');
    expect(formatSize(104857600)).toBe('100.0 MB');
  });

  it('formats GB', () => {
    expect(formatSize(1073741824)).toBe('1.0 GB');
    expect(formatSize(1610612736)).toBe('1.5 GB');
  });

  it('treats negative as 0', () => {
    expect(formatSize(-100)).toBe('0 B');
  });
});

describe('getDirectorySize', () => {
  const testDir = join(tmpdir(), 'size-test-' + Date.now());

  beforeEach(async () => {
    await mkdir(testDir, { recursive: true });
  });

  afterEach(async () => {
    await rm(testDir, { recursive: true, force: true });
  });

  it('returns 0 for empty directory', async () => {
    const size = await getDirectorySize(testDir);
    expect(size).toBe(0);
  });

  it('calculates single file size', async () => {
    const content = 'a'.repeat(1000);
    await writeFile(join(testDir, 'file.txt'), content);
    const size = await getDirectorySize(testDir);
    expect(size).toBe(1000);
  });

  it('calculates total size of multiple files', async () => {
    await writeFile(join(testDir, 'file1.txt'), 'a'.repeat(500));
    await writeFile(join(testDir, 'file2.txt'), 'b'.repeat(300));
    const size = await getDirectorySize(testDir);
    expect(size).toBe(800);
  });

  it('includes nested directory sizes', async () => {
    const subDir = join(testDir, 'subdir');
    await mkdir(subDir, { recursive: true });
    await writeFile(join(testDir, 'root.txt'), 'a'.repeat(100));
    await writeFile(join(subDir, 'nested.txt'), 'b'.repeat(200));
    const size = await getDirectorySize(testDir);
    expect(size).toBe(300);
  });

  it('returns 0 for non-existent directory', async () => {
    const size = await getDirectorySize('/nonexistent/path/12345');
    expect(size).toBe(0);
  });
});
