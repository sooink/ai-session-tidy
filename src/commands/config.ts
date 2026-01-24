import { Command } from 'commander';
import inquirer from 'inquirer';
import { homedir } from 'os';
import { resolve } from 'path';

import { logger } from '../utils/logger.js';
import { tildify } from '../utils/paths.js';
import {
  loadConfig,
  addWatchPath,
  removeWatchPath,
  getWatchPaths,
  getWatchDelay,
  setWatchDelay,
  getWatchDepth,
  setWatchDepth,
  resetConfig,
  addIgnorePath,
  removeIgnorePath,
  getIgnorePaths,
} from '../utils/config.js';

export const configCommand = new Command('config').description(
  'Manage configuration'
);

const pathCommand = new Command('path').description('Manage watch paths');

pathCommand
  .command('add <path>')
  .description('Add a watch path')
  .action((path: string) => {
    const resolved = resolve(path.replace(/^~/, homedir()));
    const home = homedir();

    // Warn if adding home directory or its parent
    if (resolved === home || home.startsWith(resolved + '/')) {
      logger.warn('Warning: Watching home directory is not recommended.');
      logger.warn('Many system folders will be excluded automatically.');
      logger.warn('Consider adding specific project folders instead.');
      console.log();
    }

    addWatchPath(path);
    logger.success(`Added: ${path}`);
  });

pathCommand
  .command('remove <path>')
  .description('Remove a watch path')
  .action((path: string) => {
    const removed = removeWatchPath(path);
    if (removed) {
      logger.success(`Removed: ${path}`);
    } else {
      logger.warn(`Path not found: ${path}`);
    }
  });

pathCommand
  .command('list')
  .description('List watch paths')
  .action(() => {
    const paths = getWatchPaths();
    if (!paths || paths.length === 0) {
      logger.info('No watch paths configured.');
      return;
    }
    console.log();
    for (const p of paths) {
      console.log(`  ${tildify(p)}`);
    }
  });

configCommand.addCommand(pathCommand);

const ignoreCommand = new Command('ignore').description('Manage ignore paths');

ignoreCommand
  .command('add <path>')
  .description('Add a path to ignore from watching')
  .action((path: string) => {
    addIgnorePath(path);
    logger.success(`Added to ignore: ${path}`);
  });

ignoreCommand
  .command('remove <path>')
  .description('Remove a path from ignore list')
  .action((path: string) => {
    const removed = removeIgnorePath(path);
    if (removed) {
      logger.success(`Removed from ignore: ${path}`);
    } else {
      logger.warn(`Path not found: ${path}`);
    }
  });

ignoreCommand
  .command('list')
  .description('List ignored paths')
  .action(() => {
    const paths = getIgnorePaths();
    if (!paths || paths.length === 0) {
      logger.info('No ignore paths configured.');
      return;
    }
    console.log();
    for (const p of paths) {
      console.log(`  ${tildify(p)}`);
    }
  });

configCommand.addCommand(ignoreCommand);

const DEFAULT_DELAY_MINUTES = 5;
const MAX_DELAY_MINUTES = 10;

configCommand
  .command('delay [minutes]')
  .description(`Get or set watch delay in minutes (default: ${DEFAULT_DELAY_MINUTES}, max: ${MAX_DELAY_MINUTES})`)
  .action((minutes?: string) => {
    if (minutes === undefined) {
      // Get current delay
      const delay = getWatchDelay() ?? DEFAULT_DELAY_MINUTES;
      console.log(`Watch delay: ${String(delay)} minute(s)`);
    } else {
      // Set delay
      const value = parseInt(minutes, 10);
      if (isNaN(value) || value < 1) {
        logger.error('Invalid delay value. Must be a positive number.');
        return;
      }
      if (value > MAX_DELAY_MINUTES) {
        logger.warn(`Maximum delay is ${String(MAX_DELAY_MINUTES)} minutes. Setting to ${String(MAX_DELAY_MINUTES)}.`);
        setWatchDelay(MAX_DELAY_MINUTES);
        return;
      }
      setWatchDelay(value);
      logger.success(`Watch delay set to ${String(value)} minute(s)`);
    }
  });

const DEFAULT_DEPTH = 3;
const MAX_DEPTH = 5;

configCommand
  .command('depth [level]')
  .description('Get or set watch depth (default: 3, max: 5)')
  .action((level?: string) => {
    if (level === undefined) {
      const depth = getWatchDepth() ?? DEFAULT_DEPTH;
      console.log(`Watch depth: ${String(depth)}`);
    } else {
      const value = parseInt(level, 10);
      if (isNaN(value) || value < 1) {
        logger.error('Invalid depth value. Must be a positive number.');
        return;
      }
      if (value > MAX_DEPTH) {
        logger.warn(`Maximum depth is ${String(MAX_DEPTH)}. Setting to ${String(MAX_DEPTH)}.`);
      }
      setWatchDepth(value);
      const actualValue = Math.min(value, MAX_DEPTH);
      logger.success(`Watch depth set to ${String(actualValue)}`);
    }
  });

configCommand
  .command('show')
  .description('Show all configuration')
  .action(() => {
    const config = loadConfig();
    console.log(JSON.stringify(config, null, 2));
  });

configCommand
  .command('reset')
  .description('Reset configuration to defaults')
  .option('-f, --force', 'Skip confirmation prompt')
  .action(async (options: { force?: boolean }) => {
    if (!options.force) {
      if (!process.stdout.isTTY) {
        logger.error('Confirmation requires a TTY. Use -f to skip confirmation.');
        return;
      }
      const { confirmed } = await inquirer.prompt<{ confirmed: boolean }>([
        {
          type: 'confirm',
          name: 'confirmed',
          message: 'Reset all configuration to defaults?',
          default: false,
        },
      ]);

      if (!confirmed) {
        logger.info('Cancelled.');
        return;
      }
    }

    resetConfig();
    logger.success('Configuration reset to defaults.');
  });
