import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { homedir } from 'os';
import { dirname, join, resolve } from 'path';
import { fileURLToPath } from 'url';

const CONFIG_VERSION = '0.1';

export function getAppVersion(): string {
  const __dirname = dirname(fileURLToPath(import.meta.url));
  // Try multiple paths (source vs bundled)
  const paths = [
    join(__dirname, '..', '..', 'package.json'), // from src/utils/
    join(__dirname, '..', 'package.json'),       // from dist/
  ];

  for (const packagePath of paths) {
    try {
      if (existsSync(packagePath)) {
        const content = readFileSync(packagePath, 'utf-8');
        const pkg = JSON.parse(content) as { version: string };
        return pkg.version;
      }
    } catch {
      continue;
    }
  }
  return 'unknown';
}

export interface Config {
  configVersion?: string; // config schema version for migration
  watchPaths?: string[];
  watchDelay?: number; // minutes
  watchDepth?: number; // folder depth (default: 3, max: 5)
  ignorePaths?: string[]; // paths to ignore from watching
}

function getConfigPath(): string {
  return join(homedir(), '.config', 'ai-session-tidy', 'config.json');
}

export function loadConfig(): Config {
  const configPath = getConfigPath();

  if (!existsSync(configPath)) {
    return {};
  }

  try {
    const content = readFileSync(configPath, 'utf-8');
    return JSON.parse(content) as Config;
  } catch {
    return {};
  }
}

export function saveConfig(config: Config): void {
  const configPath = getConfigPath();
  const configDir = dirname(configPath);

  if (!existsSync(configDir)) {
    mkdirSync(configDir, { recursive: true });
  }

  // Remove deprecated 'version' field if present
  const { version: _removed, ...cleanConfig } = config as Config & { version?: string };

  const configWithVersion: Config = {
    configVersion: CONFIG_VERSION,
    ...cleanConfig,
  };

  writeFileSync(configPath, JSON.stringify(configWithVersion, null, 2), 'utf-8');
}

export function getWatchPaths(): string[] | undefined {
  const config = loadConfig();
  return config.watchPaths;
}

export function setWatchPaths(paths: string[]): void {
  const config = loadConfig();
  config.watchPaths = paths;
  saveConfig(config);
}

export function addWatchPath(path: string): void {
  const config = loadConfig();
  const resolved = resolve(path.replace(/^~/, homedir()));
  const paths = config.watchPaths ?? [];
  if (!paths.includes(resolved)) {
    paths.push(resolved);
    config.watchPaths = paths;
    saveConfig(config);
  }
}

export function removeWatchPath(path: string): boolean {
  const config = loadConfig();
  const resolved = resolve(path.replace(/^~/, homedir()));
  const paths = config.watchPaths ?? [];
  const index = paths.indexOf(resolved);
  if (index === -1) return false;
  paths.splice(index, 1);
  config.watchPaths = paths;
  saveConfig(config);
  return true;
}

export function getWatchDelay(): number | undefined {
  const config = loadConfig();
  return config.watchDelay;
}

export function setWatchDelay(minutes: number): void {
  const config = loadConfig();
  config.watchDelay = minutes;
  saveConfig(config);
}

export function getWatchDepth(): number | undefined {
  const config = loadConfig();
  return config.watchDepth;
}

export function setWatchDepth(depth: number): void {
  const config = loadConfig();
  config.watchDepth = Math.min(depth, 5); // max 5
  saveConfig(config);
}

export function resetConfig(): void {
  saveConfig({});
}

export function getIgnorePaths(): string[] | undefined {
  const config = loadConfig();
  return config.ignorePaths;
}

export function addIgnorePath(path: string): void {
  const config = loadConfig();
  const resolved = resolve(path.replace(/^~/, homedir()));
  const paths = config.ignorePaths ?? [];
  if (!paths.includes(resolved)) {
    paths.push(resolved);
    config.ignorePaths = paths;
    saveConfig(config);
  }
}

export function removeIgnorePath(path: string): boolean {
  const config = loadConfig();
  const resolved = resolve(path.replace(/^~/, homedir()));
  const paths = config.ignorePaths ?? [];
  const index = paths.indexOf(resolved);
  if (index === -1) return false;
  paths.splice(index, 1);
  config.ignorePaths = paths;
  saveConfig(config);
  return true;
}
