import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { homedir } from 'os';
import { join } from 'path';

import { encodePath, decodePath, getConfigDir } from './paths.js';

describe('encodePath', () => {
  it('converts slashes to dashes', () => {
    expect(encodePath('/home/user/project')).toBe('-home-user-project');
  });

  it('handles empty string', () => {
    expect(encodePath('')).toBe('');
  });

  it('handles root path', () => {
    expect(encodePath('/')).toBe('-');
  });

  it('keeps Windows style paths unchanged', () => {
    expect(encodePath('C:\\Users\\project')).toBe('C:\\Users\\project');
  });
});

describe('decodePath', () => {
  it('restores dashes to slashes', () => {
    expect(decodePath('-home-user-project')).toBe('/home/user/project');
  });

  it('handles empty string', () => {
    expect(decodePath('')).toBe('');
  });

  it('restores single dash to root', () => {
    expect(decodePath('-')).toBe('/');
  });
});

describe('getConfigDir', () => {
  const originalPlatform = process.platform;

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('returns Application Support path on macOS', () => {
    vi.stubGlobal('process', { ...process, platform: 'darwin' });
    expect(getConfigDir('TestApp')).toBe(
      join(homedir(), 'Library/Application Support', 'TestApp')
    );
  });

  it('returns APPDATA path on Windows', () => {
    const mockAppData = 'C:\\Users\\Test\\AppData\\Roaming';
    vi.stubGlobal('process', {
      ...process,
      platform: 'win32',
      env: { ...process.env, APPDATA: mockAppData },
    });
    expect(getConfigDir('TestApp')).toBe(join(mockAppData, 'TestApp'));
  });

  it('returns .config path on Linux', () => {
    vi.stubGlobal('process', { ...process, platform: 'linux' });
    expect(getConfigDir('TestApp')).toBe(join(homedir(), '.config', 'TestApp'));
  });
});

describe('getClaudeProjectsDir', () => {
  it('returns ~/.claude/projects path', async () => {
    const { getClaudeProjectsDir } = await import('./paths.js');
    expect(getClaudeProjectsDir()).toBe(join(homedir(), '.claude', 'projects'));
  });
});

describe('getCursorWorkspaceDir', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('returns Cursor workspaceStorage path on macOS', async () => {
    vi.stubGlobal('process', { ...process, platform: 'darwin' });
    const { getCursorWorkspaceDir } = await import('./paths.js');
    expect(getCursorWorkspaceDir()).toBe(
      join(
        homedir(),
        'Library/Application Support',
        'Cursor',
        'User',
        'workspaceStorage'
      )
    );
  });
});

