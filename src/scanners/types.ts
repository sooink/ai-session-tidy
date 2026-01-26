export type ToolName = 'claude-code' | 'cursor';

export type SessionType = 'session' | 'config' | 'session-env' | 'todos' | 'file-history' | 'tasks';

export interface ConfigStats {
  lastCost?: number;
  lastTotalInputTokens?: number;
  lastTotalOutputTokens?: number;
}

export interface OrphanedSession {
  toolName: ToolName;
  sessionPath: string;
  projectPath: string;
  size: number;
  lastModified: Date;
  /** 'session' = folder, 'config' = JSON config entry */
  type?: SessionType;
  /** Stats for config entries (cost, tokens) */
  configStats?: ConfigStats;
}

export interface ScanResult {
  toolName: ToolName;
  sessions: OrphanedSession[];
  totalSize: number;
  scanDuration: number;
}

export interface Scanner {
  name: ToolName;
  isAvailable(): Promise<boolean>;
  scan(): Promise<ScanResult>;
}
