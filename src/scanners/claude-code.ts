import { readdir, readFile, stat, access } from 'fs/promises';
import { join } from 'path';
import { createReadStream } from 'fs';
import { createInterface } from 'readline';

import type { Scanner, ScanResult, OrphanedSession } from './types.js';
import {
  decodePath,
  getClaudeProjectsDir,
  getClaudeConfigPath,
  getClaudeSessionEnvDir,
  getClaudeTodosDir,
  getClaudeFileHistoryDir,
  getClaudeTasksDir,
} from '../utils/paths.js';
import { getDirectorySize } from '../utils/size.js';

interface ClaudeProjectData {
  lastCost?: number;
  lastTotalInputTokens?: number;
  lastTotalOutputTokens?: number;
  [key: string]: unknown;
}

interface ClaudeConfig {
  projects?: Record<string, ClaudeProjectData>;
  [key: string]: unknown;
}

interface SessionEntry {
  cwd?: string;
}

export interface ClaudeCodeScannerOptions {
  projectsDir?: string;
  configPath?: string | null; // null to disable config scanning
  sessionEnvDir?: string | null; // null to disable session-env scanning
  todosDir?: string | null; // null to disable todos scanning
  fileHistoryDir?: string | null; // null to disable file-history scanning
  tasksDir?: string | null; // null to disable tasks scanning
}

export class ClaudeCodeScanner implements Scanner {
  readonly name = 'claude-code' as const;
  private readonly projectsDir: string;
  private readonly configPath: string | null;
  private readonly sessionEnvDir: string | null;
  private readonly todosDir: string | null;
  private readonly fileHistoryDir: string | null;
  private readonly tasksDir: string | null;

  constructor(projectsDirOrOptions?: string | ClaudeCodeScannerOptions) {
    if (typeof projectsDirOrOptions === 'string') {
      // Backward compatibility: treat string as projectsDir, disable other scans
      this.projectsDir = projectsDirOrOptions;
      this.configPath = null;
      this.sessionEnvDir = null;
      this.todosDir = null;
      this.fileHistoryDir = null;
      this.tasksDir = null;
    } else if (projectsDirOrOptions) {
      this.projectsDir = projectsDirOrOptions.projectsDir ?? getClaudeProjectsDir();
      this.configPath = projectsDirOrOptions.configPath === undefined
        ? getClaudeConfigPath()
        : projectsDirOrOptions.configPath;
      this.sessionEnvDir = projectsDirOrOptions.sessionEnvDir === undefined
        ? getClaudeSessionEnvDir()
        : projectsDirOrOptions.sessionEnvDir;
      this.todosDir = projectsDirOrOptions.todosDir === undefined
        ? getClaudeTodosDir()
        : projectsDirOrOptions.todosDir;
      this.fileHistoryDir = projectsDirOrOptions.fileHistoryDir === undefined
        ? getClaudeFileHistoryDir()
        : projectsDirOrOptions.fileHistoryDir;
      this.tasksDir = projectsDirOrOptions.tasksDir === undefined
        ? getClaudeTasksDir()
        : projectsDirOrOptions.tasksDir;
    } else {
      this.projectsDir = getClaudeProjectsDir();
      this.configPath = getClaudeConfigPath();
      this.sessionEnvDir = getClaudeSessionEnvDir();
      this.todosDir = getClaudeTodosDir();
      this.fileHistoryDir = getClaudeFileHistoryDir();
      this.tasksDir = getClaudeTasksDir();
    }
  }

  async isAvailable(): Promise<boolean> {
    try {
      await access(this.projectsDir);
      return true;
    } catch {
      return false;
    }
  }

  async scan(): Promise<ScanResult> {
    const startTime = performance.now();
    const sessions: OrphanedSession[] = [];

    // 1. Scan session folders
    if (await this.isAvailable()) {
      const entries = await readdir(this.projectsDir, { withFileTypes: true });

      for (const entry of entries) {
        if (!entry.isDirectory()) continue;

        const sessionPath = join(this.projectsDir, entry.name);

        // Extract actual project path from JSONL file
        let projectPath = await this.extractProjectPath(sessionPath);

        // Fallback to decoding if path not found in JSONL
        if (!projectPath) {
          projectPath = decodePath(entry.name);
        }

        // Check if original project exists
        const projectExists = await this.pathExists(projectPath);
        if (projectExists) continue;

        // Exclude empty directories
        const size = await getDirectorySize(sessionPath);
        if (size === 0) continue;

        // Get last modified time
        const lastModified = await this.getLastModified(sessionPath);

        sessions.push({
          toolName: this.name,
          sessionPath,
          projectPath,
          size,
          lastModified,
          type: 'session',
        });
      }
    }

    // 2. Scan ~/.claude.json config file
    const configSessions = await this.scanConfigFile();
    sessions.push(...configSessions);

    // 3. Scan ~/.claude/session-env empty folders
    const sessionEnvSessions = await this.scanSessionEnvDir();
    sessions.push(...sessionEnvSessions);

    // 4. Collect valid session UUIDs then scan todos/file-history
    const validSessionIds = await this.collectValidSessionIds();

    // 5. Scan ~/.claude/todos for orphaned files
    const todosSessions = await this.scanTodosDir(validSessionIds);
    sessions.push(...todosSessions);

    // 6. Scan ~/.claude/file-history for orphaned folders
    const fileHistorySessions = await this.scanFileHistoryDir(validSessionIds);
    sessions.push(...fileHistorySessions);

    // 7. Scan ~/.claude/tasks for orphaned folders
    const tasksSessions = await this.scanTasksDir(validSessionIds);
    sessions.push(...tasksSessions);

    const totalSize = sessions.reduce((sum, s) => sum + s.size, 0);

    return {
      toolName: this.name,
      sessions,
      totalSize,
      scanDuration: performance.now() - startTime,
    };
  }

  /**
   * Detect orphaned projects from ~/.claude.json projects entries
   */
  private async scanConfigFile(): Promise<OrphanedSession[]> {
    if (!this.configPath) {
      return [];
    }

    const configPath = this.configPath;
    const orphanedConfigs: OrphanedSession[] = [];

    try {
      const content = await readFile(configPath, 'utf-8');
      const config: ClaudeConfig = JSON.parse(content);
      const configStat = await stat(configPath);

      if (!config.projects || typeof config.projects !== 'object') {
        return [];
      }

      for (const [projectPath, projectData] of Object.entries(config.projects)) {
        const projectExists = await this.pathExists(projectPath);
        if (!projectExists) {
          orphanedConfigs.push({
            toolName: this.name,
            sessionPath: configPath,
            projectPath,
            size: 0, // config entries have negligible size
            lastModified: configStat.mtime,
            type: 'config',
            configStats: {
              lastCost: projectData.lastCost,
              lastTotalInputTokens: projectData.lastTotalInputTokens,
              lastTotalOutputTokens: projectData.lastTotalOutputTokens,
            },
          });
        }
      }
    } catch {
      // Ignore if config file doesn't exist or read fails
    }

    return orphanedConfigs;
  }

  /**
   * Detect empty session environment folders from ~/.claude/session-env
   */
  private async scanSessionEnvDir(): Promise<OrphanedSession[]> {
    if (!this.sessionEnvDir) {
      return [];
    }

    const orphanedEnvs: OrphanedSession[] = [];

    try {
      await access(this.sessionEnvDir);
      const entries = await readdir(this.sessionEnvDir, { withFileTypes: true });

      for (const entry of entries) {
        if (!entry.isDirectory()) continue;

        const envPath = join(this.sessionEnvDir, entry.name);
        const files = await readdir(envPath);

        // Only treat empty folders as orphaned
        if (files.length === 0) {
          const envStat = await stat(envPath);
          orphanedEnvs.push({
            toolName: this.name,
            sessionPath: envPath,
            projectPath: entry.name, // UUID
            size: 0,
            lastModified: envStat.mtime,
            type: 'session-env',
          });
        }
      }
    } catch {
      // Ignore if directory doesn't exist or access fails
    }

    return orphanedEnvs;
  }

  /**
   * Collect valid session UUIDs from all projects
   */
  private async collectValidSessionIds(): Promise<Set<string>> {
    const sessionIds = new Set<string>();

    try {
      const projectDirs = await readdir(this.projectsDir, { withFileTypes: true });

      for (const projectDir of projectDirs) {
        if (!projectDir.isDirectory()) continue;

        const projectPath = join(this.projectsDir, projectDir.name);
        const files = await readdir(projectPath);

        for (const file of files) {
          if (file.endsWith('.jsonl')) {
            // Extract UUID from UUID.jsonl
            const sessionId = file.replace('.jsonl', '');
            sessionIds.add(sessionId);
          }
        }
      }
    } catch {
      // Return empty Set if directory access fails
    }

    return sessionIds;
  }

  /**
   * Detect orphaned todo files from ~/.claude/todos
   * Filename pattern: {session-uuid}-agent-{agent-uuid}.json
   */
  private async scanTodosDir(validSessionIds: Set<string>): Promise<OrphanedSession[]> {
    if (!this.todosDir) {
      return [];
    }

    const orphanedTodos: OrphanedSession[] = [];

    try {
      await access(this.todosDir);
      const entries = await readdir(this.todosDir, { withFileTypes: true });

      for (const entry of entries) {
        if (!entry.isFile() || !entry.name.endsWith('.json')) continue;

        // Extract session UUID from filename (first UUID)
        const sessionId = entry.name.split('-agent-')[0];
        if (!sessionId) continue;

        // Orphan if not in valid session IDs
        if (!validSessionIds.has(sessionId)) {
          const todoPath = join(this.todosDir, entry.name);
          const todoStat = await stat(todoPath);

          orphanedTodos.push({
            toolName: this.name,
            sessionPath: todoPath,
            projectPath: sessionId, // Session UUID
            size: todoStat.size,
            lastModified: todoStat.mtime,
            type: 'todos',
          });
        }
      }
    } catch {
      // Ignore if directory doesn't exist or access fails
    }

    return orphanedTodos;
  }

  /**
   * Detect orphaned folders from ~/.claude/file-history
   * Folder name is the session UUID
   */
  private async scanFileHistoryDir(validSessionIds: Set<string>): Promise<OrphanedSession[]> {
    if (!this.fileHistoryDir) {
      return [];
    }

    const orphanedHistories: OrphanedSession[] = [];

    try {
      await access(this.fileHistoryDir);
      const entries = await readdir(this.fileHistoryDir, { withFileTypes: true });

      for (const entry of entries) {
        if (!entry.isDirectory()) continue;

        const sessionId = entry.name;

        // Orphan if not in valid session IDs
        if (!validSessionIds.has(sessionId)) {
          const historyPath = join(this.fileHistoryDir, entry.name);
          const size = await getDirectorySize(historyPath);
          const historyStat = await stat(historyPath);

          orphanedHistories.push({
            toolName: this.name,
            sessionPath: historyPath,
            projectPath: sessionId, // Session UUID
            size,
            lastModified: historyStat.mtime,
            type: 'file-history',
          });
        }
      }
    } catch {
      // Ignore if directory doesn't exist or access fails
    }

    return orphanedHistories;
  }

  /**
   * Detect orphaned folders from ~/.claude/tasks
   * Folder name is the session UUID, contains .lock file
   */
  private async scanTasksDir(validSessionIds: Set<string>): Promise<OrphanedSession[]> {
    if (!this.tasksDir) {
      return [];
    }

    const orphanedTasks: OrphanedSession[] = [];

    try {
      await access(this.tasksDir);
      const entries = await readdir(this.tasksDir, { withFileTypes: true });

      for (const entry of entries) {
        if (!entry.isDirectory()) continue;

        const sessionId = entry.name;

        // Orphan if not in valid session IDs
        if (!validSessionIds.has(sessionId)) {
          const taskPath = join(this.tasksDir, entry.name);
          const size = await getDirectorySize(taskPath);
          const taskStat = await stat(taskPath);

          orphanedTasks.push({
            toolName: this.name,
            sessionPath: taskPath,
            projectPath: sessionId, // Session UUID
            size,
            lastModified: taskStat.mtime,
            type: 'tasks',
          });
        }
      }
    } catch {
      // Ignore if directory doesn't exist or access fails
    }

    return orphanedTasks;
  }

  /**
   * Extract project path (cwd) from JSONL file
   */
  private async extractProjectPath(sessionDir: string): Promise<string | null> {
    try {
      const files = await readdir(sessionDir);
      const jsonlFile = files.find((f) => f.endsWith('.jsonl'));

      if (!jsonlFile) return null;

      const jsonlPath = join(sessionDir, jsonlFile);

      // Read only first few lines to find cwd
      const cwd = await this.findCwdInJsonl(jsonlPath);
      return cwd;
    } catch {
      return null;
    }
  }

  private async findCwdInJsonl(jsonlPath: string): Promise<string | null> {
    return new Promise((resolve) => {
      const stream = createReadStream(jsonlPath, { encoding: 'utf-8' });
      const rl = createInterface({ input: stream, crlfDelay: Infinity });

      let found = false;
      let lineCount = 0;
      const maxLines = 10; // Check only first 10 lines

      rl.on('line', (line) => {
        if (found || lineCount >= maxLines) {
          rl.close();
          return;
        }

        lineCount++;

        try {
          const entry: SessionEntry = JSON.parse(line);
          if (entry.cwd) {
            found = true;
            rl.close();
            stream.destroy();
            resolve(entry.cwd);
          }
        } catch {
          // Ignore JSON parse failures
        }
      });

      rl.on('close', () => {
        if (!found) resolve(null);
      });

      rl.on('error', () => {
        resolve(null);
      });
    });
  }

  private async pathExists(path: string): Promise<boolean> {
    try {
      await access(path);
      return true;
    } catch {
      return false;
    }
  }

  private async getLastModified(dirPath: string): Promise<Date> {
    try {
      const entries = await readdir(dirPath, { withFileTypes: true });
      let latestTime = 0;

      for (const entry of entries) {
        const fullPath = join(dirPath, entry.name);
        const fileStat = await stat(fullPath);
        const mtime = fileStat.mtimeMs;

        if (mtime > latestTime) {
          latestTime = mtime;
        }
      }

      return latestTime > 0 ? new Date(latestTime) : new Date();
    } catch {
      return new Date();
    }
  }
}
