import { homedir } from 'os';
import { join, dirname } from 'path';
import { readFile, writeFile, unlink, mkdir } from 'fs/promises';
import { existsSync } from 'fs';
import { execSync } from 'child_process';

const SERVICE_LABEL = 'sooink.ai-session-tidy.watcher';
const PLIST_FILENAME = `${SERVICE_LABEL}.plist`;

export type ServiceStatus = 'running' | 'stopped' | 'not_installed';

export interface ServiceInfo {
  status: ServiceStatus;
  pid?: number;
  label: string;
  plistPath: string;
}

function getPlistPath(): string {
  return join(homedir(), 'Library', 'LaunchAgents', PLIST_FILENAME);
}

function getNodePath(): string {
  // Get absolute path to node executable
  return process.execPath;
}

function getScriptPath(): string {
  // Get absolute path to the CLI script
  const scriptPath = process.argv[1];
  if (scriptPath && existsSync(scriptPath)) {
    return scriptPath;
  }
  throw new Error('Could not determine script path');
}

function generatePlist(options: {
  label: string;
  nodePath: string;
  scriptPath: string;
  args: string[];
}): string {
  const allArgs = [options.nodePath, options.scriptPath, ...options.args];
  const argsXml = allArgs.map((arg) => `    <string>${arg}</string>`).join('\n');

  const home = homedir();

  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${options.label}</string>
  <key>EnvironmentVariables</key>
  <dict>
    <key>HOME</key>
    <string>${home}</string>
  </dict>
  <key>ProgramArguments</key>
  <array>
${argsXml}
  </array>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>StandardOutPath</key>
  <string>${join(home, '.ai-session-tidy', 'watcher.log')}</string>
  <key>StandardErrorPath</key>
  <string>${join(home, '.ai-session-tidy', 'watcher.error.log')}</string>
</dict>
</plist>`;
}

export class ServiceManager {
  private readonly plistPath: string;

  constructor() {
    this.plistPath = getPlistPath();
  }

  isSupported(): boolean {
    return process.platform === 'darwin';
  }

  async install(): Promise<void> {
    if (!this.isSupported()) {
      throw new Error('Service management is only supported on macOS');
    }

    // Ensure LaunchAgents directory exists
    const launchAgentsDir = dirname(this.plistPath);
    if (!existsSync(launchAgentsDir)) {
      await mkdir(launchAgentsDir, { recursive: true });
    }

    // Ensure log directory exists and clear old logs
    const logDir = join(homedir(), '.ai-session-tidy');
    if (!existsSync(logDir)) {
      await mkdir(logDir, { recursive: true });
    }

    // Clear old log files
    const stdoutPath = join(logDir, 'watcher.log');
    const stderrPath = join(logDir, 'watcher.error.log');
    await writeFile(stdoutPath, '', 'utf-8');
    await writeFile(stderrPath, '', 'utf-8');

    const plistContent = generatePlist({
      label: SERVICE_LABEL,
      nodePath: getNodePath(),
      scriptPath: getScriptPath(),
      args: ['watch', 'run'],
    });

    await writeFile(this.plistPath, plistContent, 'utf-8');
  }

  async uninstall(): Promise<void> {
    if (existsSync(this.plistPath)) {
      await unlink(this.plistPath);
    }
  }

  async start(): Promise<void> {
    if (!this.isSupported()) {
      throw new Error('Service management is only supported on macOS');
    }

    if (!existsSync(this.plistPath)) {
      throw new Error('Service not installed. Run "watch start" to install and start.');
    }

    // Clear old log files before starting
    const logDir = join(homedir(), '.ai-session-tidy');
    const stdoutPath = join(logDir, 'watcher.log');
    const stderrPath = join(logDir, 'watcher.error.log');
    if (existsSync(stdoutPath)) {
      await writeFile(stdoutPath, '', 'utf-8');
    }
    if (existsSync(stderrPath)) {
      await writeFile(stderrPath, '', 'utf-8');
    }

    try {
      execSync(`launchctl load "${this.plistPath}"`, { stdio: 'pipe' });
    } catch (error) {
      // Already loaded is not an error
      const message = error instanceof Error ? error.message : String(error);
      if (!message.includes('already loaded')) {
        throw error;
      }
    }
  }

  async stop(): Promise<void> {
    if (!this.isSupported()) {
      throw new Error('Service management is only supported on macOS');
    }

    if (!existsSync(this.plistPath)) {
      return; // Nothing to stop
    }

    try {
      execSync(`launchctl unload "${this.plistPath}"`, { stdio: 'pipe' });
    } catch {
      // Ignore errors when stopping (might not be running)
    }
  }

  async status(): Promise<ServiceInfo> {
    const info: ServiceInfo = {
      status: 'not_installed',
      label: SERVICE_LABEL,
      plistPath: this.plistPath,
    };

    if (!this.isSupported()) {
      return info;
    }

    if (!existsSync(this.plistPath)) {
      return info;
    }

    try {
      const output = execSync('launchctl list', { encoding: 'utf-8' });
      const lines = output.split('\n');

      for (const line of lines) {
        if (line.includes(SERVICE_LABEL)) {
          const parts = line.split(/\s+/);
          const pid = parseInt(parts[0] ?? '', 10);

          if (!isNaN(pid) && pid > 0) {
            info.status = 'running';
            info.pid = pid;
          } else {
            info.status = 'stopped';
          }
          return info;
        }
      }

      // plist exists but not loaded
      info.status = 'stopped';
      return info;
    } catch {
      info.status = 'stopped';
      return info;
    }
  }

  async getLogs(lines: number = 50): Promise<{ stdout: string; stderr: string }> {
    const logDir = join(homedir(), '.ai-session-tidy');
    const stdoutPath = join(logDir, 'watcher.log');
    const stderrPath = join(logDir, 'watcher.error.log');

    let stdout = '';
    let stderr = '';

    try {
      if (existsSync(stdoutPath)) {
        const content = await readFile(stdoutPath, 'utf-8');
        const logLines = content.split('\n');
        stdout = logLines.slice(-lines).join('\n');
      }
    } catch {
      // Ignore read errors
    }

    try {
      if (existsSync(stderrPath)) {
        const content = await readFile(stderrPath, 'utf-8');
        const logLines = content.split('\n');
        stderr = logLines.slice(-lines).join('\n');
      }
    } catch {
      // Ignore read errors
    }

    return { stdout, stderr };
  }
}

export const serviceManager = new ServiceManager();
