import { existsSync } from 'fs';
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
 * Handles hyphenated folder names by checking filesystem
 *
 * -Users-kory-my-project → /Users/kory/my-project (if exists)
 * -Users-kory-my-project → /Users/kory/my/project (fallback)
 */
export function decodePath(encoded: string): string {
  if (encoded === '') return '';
  if (!encoded.startsWith('-')) return encoded;

  // Split by dash (remove leading dash first)
  const parts = encoded.slice(1).split('-');

  // Try to reconstruct path by checking filesystem
  return reconstructPath(parts, '');
}

/**
 * Recursively reconstruct path by trying different combinations
 */
function reconstructPath(parts: string[], currentPath: string): string {
  if (parts.length === 0) return currentPath;

  // Try combining segments (longest first to prefer hyphenated names)
  for (let len = parts.length; len >= 1; len--) {
    const segment = parts.slice(0, len).join('-');
    const testPath = currentPath + '/' + segment;

    if (existsSync(testPath)) {
      // Found existing path, continue with remaining parts
      const result = reconstructPath(parts.slice(len), testPath);
      // Verify the final path exists (or is the best we can do)
      if (existsSync(result) || parts.slice(len).length === 0) {
        return result;
      }
    }
  }

  // No existing path found, use simple decode for remaining parts
  return currentPath + '/' + parts.join('/');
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
 * Claude Code tasks directory path (~/.claude/tasks)
 */
export function getClaudeTasksDir(): string {
  return join(homedir(), '.claude', 'tasks');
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
