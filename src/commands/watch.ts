import { Command } from 'commander';
import chalk from 'chalk';
import { existsSync } from 'fs';
import { homedir } from 'os';
import { join, resolve } from 'path';

import { logger } from '../utils/logger.js';
import { formatSize } from '../utils/size.js';
import { tildify } from '../utils/paths.js';
import { getWatchPaths as getConfigWatchPaths, setWatchPaths, getWatchDelay, getWatchDepth, getIgnorePaths } from '../utils/config.js';
import {
  createAllScanners,
  getAvailableScanners,
  runAllScanners,
} from '../scanners/index.js';
import { Watcher } from '../core/watcher.js';
import { Cleaner } from '../core/cleaner.js';
import { serviceManager } from '../core/service.js';

const DEFAULT_DELAY_MINUTES = 5;
const MAX_DELAY_MINUTES = 10;

interface RunOptions {
  delay?: string;
  path?: string[];
  noSave?: boolean;
  noTrash?: boolean;
  verbose?: boolean;
}

export const watchCommand = new Command('watch')
  .description('Watch for project deletions and auto-clean orphaned sessions');

// Run subcommand (default) - foreground execution
const runCommand = new Command('run')
  .description('Run watcher in foreground (default)')
  .option(
    '-p, --path <path>',
    'Path to watch (can be used multiple times, saves to config)',
    (value: string, previous: string[]) => previous.concat([value]),
    [] as string[]
  )
  .option('--no-save', 'Do not save paths to config')
  .option(
    '-d, --delay <minutes>',
    `Delay before cleanup (default: ${DEFAULT_DELAY_MINUTES}, max: ${MAX_DELAY_MINUTES} minutes)`
  )
  .option('--no-trash', 'Permanently delete instead of moving to trash')
  .option('-v, --verbose', 'Enable verbose output')
  .action(runWatcher);

// Start subcommand - install and start as OS service
const startCommand = new Command('start')
  .description('Start watcher as OS service (background + auto-start at login)')
  .action(async () => {
    const supported = serviceManager.isSupported();
    if (!supported) {
      logger.error('Service management is only supported on macOS.');
      logger.info('Use "watch run" to run the watcher in foreground.');
      return;
    }

    try {
      // Check current status
      const currentStatus = await serviceManager.status();
      if (currentStatus.status === 'running') {
        logger.info('Watcher service is already running.');
        return;
      }

      // Install and start
      logger.info('Installing watcher service...');
      await serviceManager.install();

      logger.info('Starting watcher service...');
      await serviceManager.start();

      // Verify
      const status = await serviceManager.status();
      if (status.status === 'running') {
        logger.success(`Watcher service started (PID: ${status.pid})`);
        logger.info('The watcher will automatically start at login.');
        logger.info(`Logs: ~/.ai-session-tidy/watcher.log`);
      } else {
        logger.warn('Service installed but may not be running yet.');
        logger.info('Check status with: ai-session-tidy watch status');
      }
    } catch (error) {
      logger.error(`Failed to start service: ${error instanceof Error ? error.message : String(error)}`);
    }
  });

// Stop subcommand - stop and uninstall OS service
const stopCommand = new Command('stop')
  .description('Stop watcher service and disable auto-start')
  .action(async () => {
    const supported = serviceManager.isSupported();
    if (!supported) {
      logger.error('Service management is only supported on macOS.');
      return;
    }

    try {
      const currentStatus = await serviceManager.status();
      if (currentStatus.status === 'not_installed') {
        logger.info('Watcher service is not installed.');
        return;
      }

      logger.info('Stopping watcher service...');
      await serviceManager.stop();

      logger.info('Removing service configuration...');
      await serviceManager.uninstall();

      logger.success('Watcher service stopped and removed.');
    } catch (error) {
      logger.error(`Failed to stop service: ${error instanceof Error ? error.message : String(error)}`);
    }
  });

// Status subcommand - show service status
const statusCommand = new Command('status')
  .description('Show watcher service status')
  .option('-l, --logs [lines]', 'Show recent logs', '20')
  .action(async (options: { logs?: string }) => {
    const supported = serviceManager.isSupported();
    if (!supported) {
      logger.error('Service management is only supported on macOS.');
      return;
    }

    try {
      const status = await serviceManager.status();

      console.log();
      console.log(chalk.bold('Watcher Service Status'));
      console.log('─'.repeat(40));
      console.log(`Label:  ${status.label}`);
      console.log(`Status: ${formatStatus(status.status)}`);
      if (status.pid) {
        console.log(`PID:    ${status.pid}`);
      }
      console.log(`Plist:  ${tildify(status.plistPath)}`);
      console.log();

      if (options.logs) {
        const lines = parseInt(options.logs, 10) || 20;
        const logs = await serviceManager.getLogs(lines);

        if (logs.stdout) {
          console.log(chalk.bold('Recent Logs:'));
          console.log('─'.repeat(40));
          console.log(logs.stdout);
          console.log();
        }

        if (logs.stderr) {
          console.log(chalk.bold.red('Error Logs:'));
          console.log('─'.repeat(40));
          console.log(logs.stderr);
          console.log();
        }
      }
    } catch (error) {
      logger.error(`Failed to get status: ${error instanceof Error ? error.message : String(error)}`);
    }
  });

function formatStatus(status: string): string {
  switch (status) {
    case 'running':
      return chalk.green('running');
    case 'stopped':
      return chalk.yellow('stopped');
    case 'not_installed':
      return chalk.dim('not installed');
    default:
      return status;
  }
}

// Add subcommands
watchCommand.addCommand(runCommand, { isDefault: true });
watchCommand.addCommand(startCommand);
watchCommand.addCommand(stopCommand);
watchCommand.addCommand(statusCommand);

// The main watcher logic (foreground mode)
async function runWatcher(options: RunOptions): Promise<void> {
  // Priority: CLI option > config > default
  const configDelay = getWatchDelay();
  let delayMinutes = options.delay
    ? parseInt(options.delay, 10)
    : (configDelay ?? DEFAULT_DELAY_MINUTES);

  // Enforce max delay
  if (delayMinutes > MAX_DELAY_MINUTES) {
    logger.warn(`Maximum delay is ${MAX_DELAY_MINUTES} minutes. Using ${MAX_DELAY_MINUTES}.`);
    delayMinutes = MAX_DELAY_MINUTES;
  }

  const delayMs = delayMinutes * 60 * 1000;

  // Determine watch paths
  let watchPaths: string[];
  if (options.path && options.path.length > 0) {
    // Use paths from -p option
    watchPaths = options.path.map((p) => resolve(p.replace(/^~/, homedir())));

    // Save to config (unless --no-save)
    if (!options.noSave) {
      setWatchPaths(watchPaths);
      logger.info(`Saved watch paths to config.`);
    }
  } else {
    // Read from config or use defaults
    const configPaths = getConfigWatchPaths();
    if (configPaths && configPaths.length > 0) {
      watchPaths = configPaths;
      logger.info(`Using saved watch paths from config.`);
    } else {
      watchPaths = getDefaultWatchPaths();
      logger.info(`Using default watch paths.`);
    }
  }

  // Filter to existing paths
  const validPaths = watchPaths.filter((p) => existsSync(p));
  if (validPaths.length === 0) {
    logger.error('No valid watch paths found. Use -p to specify paths.');
    return;
  }

  if (validPaths.length < watchPaths.length) {
    const invalidPaths = watchPaths.filter((p) => !existsSync(p));
    logger.warn(`Skipping non-existent paths: ${invalidPaths.map(tildify).join(', ')}`);
  }

  // Check scanners
  const allScanners = createAllScanners();
  const availableScanners = await getAvailableScanners(allScanners);

  if (availableScanners.length === 0) {
    logger.warn('No AI coding tools detected on this system.');
    return;
  }

  const depth = getWatchDepth() ?? 3;

  logger.info(
    `Watching for project deletions (${availableScanners.map((s) => s.name).join(', ')})`
  );
  logger.info(`Watch paths: ${validPaths.map(tildify).join(', ')}`);
  logger.info(`Cleanup delay: ${String(delayMinutes)} minute(s)`);
  logger.info(`Watch depth: ${String(depth)}`);
  if (process.stdout.isTTY) {
    logger.info(chalk.dim('Press Ctrl+C to stop watching.'));
  }
  console.log();

  const cleaner = new Cleaner();

  const watcher = new Watcher({
    watchPaths: validPaths,
    delayMs,
    depth,
    ignorePaths: getIgnorePaths() ?? [],
    onDelete: async (events) => {
      // Log batch events
      const firstEvent = events[0];
      if (events.length === 1 && firstEvent) {
        logger.info(`Detected deletion: ${tildify(firstEvent.path)}`);
      } else {
        logger.info(`Detected ${events.length} deletions (debounced)`);
        if (options.verbose) {
          for (const event of events) {
            logger.debug(`  - ${tildify(event.path)}`);
          }
        }
      }

      // Scan for orphaned sessions (executed only once)
      const results = await runAllScanners(availableScanners);
      const allSessions = results.flatMap((r) => r.sessions);

      if (allSessions.length === 0) {
        if (options.verbose) {
          logger.debug('No orphaned sessions found after deletion.');
        }
        return;
      }

      // Clean up
      const cleanResult = await cleaner.clean(allSessions, {
        dryRun: false,
        useTrash: !options.noTrash,
      });

      if (cleanResult.deletedCount > 0) {
        const action = options.noTrash ? 'Deleted' : 'Moved to trash';
        const parts: string[] = [];
        const { deletedByType } = cleanResult;

        if (deletedByType.session > 0) {
          parts.push(`${deletedByType.session} session`);
        }
        if (deletedByType.sessionEnv > 0) {
          parts.push(`${deletedByType.sessionEnv} session-env`);
        }
        if (deletedByType.todos > 0) {
          parts.push(`${deletedByType.todos} todos`);
        }
        if (deletedByType.fileHistory > 0) {
          parts.push(`${deletedByType.fileHistory} file-history`);
        }
        if (deletedByType.tasks > 0) {
          parts.push(`${deletedByType.tasks} tasks`);
        }

        const summary = parts.length > 0 ? parts.join(' + ') : `${cleanResult.deletedCount} item(s)`;
        logger.success(
          `${action}: ${summary} (${formatSize(cleanResult.totalSizeDeleted)})`
        );
      }

      if (cleanResult.configEntriesRemoved > 0) {
        logger.success(
          `Removed ${cleanResult.configEntriesRemoved} config entry(ies) from ~/.claude.json`
        );
      }

      if (cleanResult.errors.length > 0) {
        logger.error(
          `Failed to clean ${cleanResult.errors.length} item(s)`
        );
      }
    },
  });

  watcher.start();

  // Handle Ctrl+C
  process.on('SIGINT', () => {
    console.log();
    logger.info('Stopping watcher...');
    watcher.stop();
    process.exit(0);
  });

  // Keep process alive
  await new Promise(() => {});
}

function getDefaultWatchPaths(): string[] {
  const home = homedir();
  return [
    join(home, 'dev'),
    join(home, 'code'),
    join(home, 'projects'),
    join(home, 'Development'),
    join(home, 'Developer'),    // macOS Xcode
    join(home, 'Documents'),
  ];
}
