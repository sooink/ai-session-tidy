import { readdir, readFile, stat, access } from 'fs/promises';
import { join } from 'path';
import { fileURLToPath } from 'url';

import type { Scanner, ScanResult, OrphanedSession } from './types.js';
import { getCursorWorkspaceDir } from '../utils/paths.js';
import { getDirectorySize } from '../utils/size.js';

interface WorkspaceJson {
  folder?: string;
}

export class CursorScanner implements Scanner {
  readonly name = 'cursor' as const;
  private readonly workspaceDir: string;

  constructor(workspaceDir?: string) {
    this.workspaceDir = workspaceDir ?? getCursorWorkspaceDir();
  }

  async isAvailable(): Promise<boolean> {
    try {
      await access(this.workspaceDir);
      return true;
    } catch {
      return false;
    }
  }

  async scan(): Promise<ScanResult> {
    const startTime = performance.now();
    const sessions: OrphanedSession[] = [];

    if (!(await this.isAvailable())) {
      return {
        toolName: this.name,
        sessions: [],
        totalSize: 0,
        scanDuration: performance.now() - startTime,
      };
    }

    const entries = await readdir(this.workspaceDir, { withFileTypes: true });

    for (const entry of entries) {
      if (!entry.isDirectory()) continue;

      const sessionPath = join(this.workspaceDir, entry.name);
      const workspaceJsonPath = join(sessionPath, 'workspace.json');

      // Read workspace.json
      const projectPath = await this.parseWorkspaceJson(workspaceJsonPath);
      if (!projectPath) continue;

      // Check if original project exists
      const projectExists = await this.pathExists(projectPath);
      if (projectExists) continue;

      // Calculate session size
      const size = await getDirectorySize(sessionPath);

      // Get last modified time
      const lastModified = await this.getLastModified(sessionPath);

      sessions.push({
        toolName: this.name,
        sessionPath,
        projectPath,
        size,
        lastModified,
      });
    }

    const totalSize = sessions.reduce((sum, s) => sum + s.size, 0);

    return {
      toolName: this.name,
      sessions,
      totalSize,
      scanDuration: performance.now() - startTime,
    };
  }

  private async parseWorkspaceJson(
    workspaceJsonPath: string
  ): Promise<string | null> {
    try {
      const content = await readFile(workspaceJsonPath, 'utf-8');
      const data: WorkspaceJson = JSON.parse(content);

      if (!data.folder) return null;

      // Convert file:// URL to regular path
      if (data.folder.startsWith('file://')) {
        return fileURLToPath(data.folder);
      }

      return data.folder;
    } catch {
      return null;
    }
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
