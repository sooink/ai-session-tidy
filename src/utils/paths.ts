import { homedir } from 'os';
import { join } from 'path';

/**
 * Encode Unix path to Claude Code style
 * /home/user/project → -home-user-project
 */
export function encodePath(path: string): string {
  if (path === '') return '';
  // Only convert Unix slashes, leave Windows paths as-is
  if (!path.includes('/')) return path;
  return path.replace(/\//g, '-');
}

/**
 * Decode Claude Code encoded path to Unix path
 * -home-user-project → /home/user/project
 */
export function decodePath(encoded: string): string {
  if (encoded === '') return '';
  // Treat as Unix encoding if it starts with a dash
  if (!encoded.startsWith('-')) return encoded;
  return encoded.replace(/-/g, '/');
}

/**
 * Return platform-specific application config directory
 */
export function getConfigDir(appName: string): string {
  switch (process.platform) {
    case 'darwin':
      return join(homedir(), 'Library/Application Support', appName);
    case 'win32':
      return join(process.env['APPDATA'] || '', appName);
    default:
      return join(homedir(), '.config', appName);
  }
}

/**
 * Claude Code projects directory path
 */
export function getClaudeProjectsDir(): string {
  return join(homedir(), '.claude', 'projects');
}

/**
 * Claude Code global config file path (~/.claude.json)
 */
export function getClaudeConfigPath(): string {
  return join(homedir(), '.claude.json');
}

/**
 * Cursor workspaceStorage directory path
 */
export function getCursorWorkspaceDir(): string {
  return join(getConfigDir('Cursor'), 'User', 'workspaceStorage');
}

/**
 * Claude Code session environment directory path (~/.claude/session-env)
 */
export function getClaudeSessionEnvDir(): string {
  return join(homedir(), '.claude', 'session-env');
}

/**
 * Claude Code todos directory path (~/.claude/todos)
 */
export function getClaudeTodosDir(): string {
  return join(homedir(), '.claude', 'todos');
}

/**
 * Claude Code file-history directory path (~/.claude/file-history)
 */
export function getClaudeFileHistoryDir(): string {
  return join(homedir(), '.claude', 'file-history');
}

/**
 * Replace home directory with ~ for display
 * /Users/user/.ai-session-tidy → ~/.ai-session-tidy
 */
export function tildify(path: string): string {
  const home = homedir();
  if (path.startsWith(home)) {
    return path.replace(home, '~');
  }
  return path;
}
