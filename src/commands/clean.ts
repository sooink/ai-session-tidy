import { basename } from 'path';

import { Command } from 'commander';
import ora from 'ora';
import chalk from 'chalk';
import inquirer from 'inquirer';

import { logger } from '../utils/logger.js';
import { formatSize } from '../utils/size.js';
import { tildify } from '../utils/paths.js';
import {
  createAllScanners,
  getAvailableScanners,
  runAllScanners,
} from '../scanners/index.js';
import { Cleaner } from '../core/cleaner.js';
import type { OrphanedSession } from '../scanners/types.js';

interface CleanOptions {
  force?: boolean;
  dryRun?: boolean;
  noTrash?: boolean;
  verbose?: boolean;
  interactive?: boolean;
}

function formatSessionChoice(session: OrphanedSession): string {
  const projectName = basename(session.projectPath);
  const isConfig = session.type === 'config';
  const toolTag = isConfig
    ? chalk.yellow('[config]')
    : chalk.cyan(`[${session.toolName}]`);
  const name = chalk.white(projectName);
  const size = isConfig ? '' : ` ${chalk.dim(`(${formatSize(session.size)})`)}`;
  const path = chalk.dim(`→ ${tildify(session.projectPath)}`);
  return `${toolTag} ${name}${size}\n      ${path}`;
}

interface GroupChoice {
  type: 'session-env' | 'todos' | 'file-history' | 'tasks';
  sessions: OrphanedSession[];
  totalSize: number;
}

function formatGroupChoice(group: GroupChoice): string {
  const labels: Record<string, string> = {
    'session-env': 'empty session-env folder',
    'todos': 'orphaned todos file',
    'file-history': 'orphaned file-history folder',
    'tasks': 'orphaned tasks folder',
  };
  const colors: Record<string, (s: string) => string> = {
    'session-env': chalk.green,
    'todos': chalk.magenta,
    'file-history': chalk.blue,
    'tasks': chalk.cyan,
  };
  const label = labels[group.type] || group.type;
  const count = group.sessions.length;
  const plural = count > 1 ? 's' : '';
  const color = colors[group.type] || chalk.white;
  return `${color(`[${group.type}]`)} ${chalk.white(`${count} ${label}${plural}`)} ${chalk.dim(`(${formatSize(group.totalSize)})`)}`;
}

export const cleanCommand = new Command('clean')
  .description('Remove orphaned session data')
  .option('-f, --force', 'Skip confirmation prompt')
  .option('-n, --dry-run', 'Show what would be deleted without deleting')
  .option('-i, --interactive', 'Select sessions to delete interactively')
  .option('--no-trash', 'Permanently delete instead of moving to trash')
  .option('-v, --verbose', 'Enable verbose output')
  .action(async (options: CleanOptions) => {
    const spinner = ora('Scanning for orphaned sessions...').start();

    try {
      // Scan
      const allScanners = createAllScanners();
      const availableScanners = await getAvailableScanners(allScanners);

      if (availableScanners.length === 0) {
        spinner.warn('No AI coding tools detected on this system.');
        return;
      }

      const results = await runAllScanners(availableScanners);
      const allSessions = results.flatMap((r) => r.sessions);
      const totalSize = results.reduce((sum, r) => sum + r.totalSize, 0);

      spinner.stop();

      if (allSessions.length === 0) {
        logger.success('No orphaned sessions found.');
        return;
      }

      // Separate by type
      const folderSessions = allSessions.filter(
        (s) => s.type === 'session' || s.type === undefined
      );
      const configEntries = allSessions.filter((s) => s.type === 'config');
      const sessionEnvEntries = allSessions.filter(
        (s) => s.type === 'session-env'
      );
      const todosEntries = allSessions.filter((s) => s.type === 'todos');
      const fileHistoryEntries = allSessions.filter(
        (s) => s.type === 'file-history'
      );
      const tasksEntries = allSessions.filter((s) => s.type === 'tasks');

      // Individual selection targets (session folders and config entries)
      const individualSessions = allSessions.filter(
        (s) =>
          s.type !== 'session-env' &&
          s.type !== 'todos' &&
          s.type !== 'file-history' &&
          s.type !== 'tasks'
      );

      // Group selection targets (session-env, todos, file-history, tasks)
      const groupChoices: GroupChoice[] = [];
      if (sessionEnvEntries.length > 0) {
        groupChoices.push({
          type: 'session-env',
          sessions: sessionEnvEntries,
          totalSize: sessionEnvEntries.reduce((sum, s) => sum + s.size, 0),
        });
      }
      if (todosEntries.length > 0) {
        groupChoices.push({
          type: 'todos',
          sessions: todosEntries,
          totalSize: todosEntries.reduce((sum, s) => sum + s.size, 0),
        });
      }
      if (fileHistoryEntries.length > 0) {
        groupChoices.push({
          type: 'file-history',
          sessions: fileHistoryEntries,
          totalSize: fileHistoryEntries.reduce((sum, s) => sum + s.size, 0),
        });
      }
      if (tasksEntries.length > 0) {
        groupChoices.push({
          type: 'tasks',
          sessions: tasksEntries,
          totalSize: tasksEntries.reduce((sum, s) => sum + s.size, 0),
        });
      }

      // Output summary
      console.log();
      const parts: string[] = [];
      if (folderSessions.length > 0) {
        parts.push(`${folderSessions.length} session folder(s)`);
      }
      if (configEntries.length > 0) {
        parts.push(`${configEntries.length} config entry(ies)`);
      }
      if (sessionEnvEntries.length > 0) {
        parts.push(`${sessionEnvEntries.length} session-env folder(s)`);
      }
      if (todosEntries.length > 0) {
        parts.push(`${todosEntries.length} todos file(s)`);
      }
      if (fileHistoryEntries.length > 0) {
        parts.push(`${fileHistoryEntries.length} file-history folder(s)`);
      }
      if (tasksEntries.length > 0) {
        parts.push(`${tasksEntries.length} tasks folder(s)`);
      }
      logger.warn(`Found ${parts.join(' + ')} (${formatSize(totalSize)})`);

      if (options.verbose && !options.interactive) {
        console.log();
        for (const session of individualSessions) {
          console.log(
            chalk.dim(`  ${session.toolName}: ${tildify(session.projectPath)}`)
          );
        }
      }

      // Interactive mode: session selection
      let sessionsToClean = allSessions;
      if (options.interactive) {
        if (!process.stdout.isTTY) {
          logger.error('Interactive mode requires a TTY. Omit -i or use -f to skip confirmation.');
          return;
        }
        // Build choices: individual sessions + group choices
        const choices: Array<{
          name: string;
          value: { type: 'individual'; session: OrphanedSession } | { type: 'group'; group: GroupChoice };
          checked: boolean;
        }> = [];

        // Add individual sessions
        for (const session of individualSessions) {
          choices.push({
            name: formatSessionChoice(session),
            value: { type: 'individual', session },
            checked: false,
          });
        }

        // Add group choices
        for (const group of groupChoices) {
          choices.push({
            name: formatGroupChoice(group),
            value: { type: 'group', group },
            checked: false,
          });
        }

        if (choices.length === 0) {
          logger.info('No selectable sessions found.');
          return;
        }

        console.log();
        const { selected } = await inquirer.prompt<{
          selected: Array<{ type: 'individual'; session: OrphanedSession } | { type: 'group'; group: GroupChoice }>;
        }>([
          {
            type: 'checkbox',
            name: 'selected',
            message: 'Select items to delete:',
            choices,
            pageSize: 15,
            loop: false,
          },
        ]);

        if (selected.length === 0) {
          logger.info('No items selected. Cancelled.');
          return;
        }

        // Clear inquirer's multi-line output (approximately N+1 lines for N selected items)
        if (process.stdout.isTTY) {
          const linesToClear = selected.length + 1;
          for (let i = 0; i < linesToClear; i++) {
            process.stdout.write('\x1B[1A\x1B[2K');
          }
        }

        // Display selected items in a clean list
        console.log(chalk.green('✔') + ' ' + chalk.bold('Selected items:'));
        for (const item of selected) {
          if (item.type === 'individual') {
            const s = item.session;
            const tag = s.type === 'config'
              ? chalk.yellow('[config]')
              : chalk.cyan(`[${s.toolName}]`);
            const size = s.type === 'config' ? '' : ` ${chalk.dim(`(${formatSize(s.size)})`)}`;
            console.log(`  ${tag} ${basename(s.projectPath)}${size}`);
            console.log(`      ${chalk.dim(`→ ${tildify(s.projectPath)}`)}`);
          } else {
            console.log(`  ${formatGroupChoice(item.group)}`);
          }
        }

        // Flatten selected items
        sessionsToClean = [];
        for (const item of selected) {
          if (item.type === 'individual') {
            sessionsToClean.push(item.session);
          } else {
            sessionsToClean.push(...item.group.sessions);
          }
        }

        const selectedSize = sessionsToClean.reduce((sum, s) => sum + s.size, 0);
        console.log();
        logger.info(
          `Selected: ${sessionsToClean.length} item(s) (${formatSize(selectedSize)})`
        );
      }

      const cleanSize = sessionsToClean.reduce((sum, s) => sum + s.size, 0);

      // Dry-run mode
      if (options.dryRun) {
        console.log();
        logger.info(
          chalk.yellow('Dry-run mode: No files will be deleted.')
        );
        console.log();

        const dryRunFolders = sessionsToClean.filter(
          (s) => s.type === 'session' || s.type === undefined
        );
        const dryRunConfigs = sessionsToClean.filter((s) => s.type === 'config');
        const dryRunEnvs = sessionsToClean.filter(
          (s) => s.type === 'session-env'
        );
        const dryRunTodos = sessionsToClean.filter((s) => s.type === 'todos');
        const dryRunHistories = sessionsToClean.filter(
          (s) => s.type === 'file-history'
        );
        const dryRunTasks = sessionsToClean.filter(
          (s) => s.type === 'tasks'
        );

        for (const session of dryRunFolders) {
          console.log(
            `  ${chalk.red('Would delete:')} ${tildify(session.sessionPath)} (${formatSize(session.size)})`
          );
        }

        if (dryRunConfigs.length > 0) {
          console.log();
          console.log(
            `  ${chalk.yellow('Would remove from ~/.claude.json:')}`
          );
          for (const config of dryRunConfigs) {
            console.log(`    - ${tildify(config.projectPath)}`);
          }
        }

        // Group items summary
        if (dryRunEnvs.length > 0) {
          console.log();
          console.log(
            `  ${chalk.green('Would delete:')} ${dryRunEnvs.length} session-env folder(s)`
          );
        }
        if (dryRunTodos.length > 0) {
          console.log();
          console.log(
            `  ${chalk.magenta('Would delete:')} ${dryRunTodos.length} todos file(s) (${formatSize(dryRunTodos.reduce((sum, s) => sum + s.size, 0))})`
          );
        }
        if (dryRunHistories.length > 0) {
          console.log();
          console.log(
            `  ${chalk.blue('Would delete:')} ${dryRunHistories.length} file-history folder(s) (${formatSize(dryRunHistories.reduce((sum, s) => sum + s.size, 0))})`
          );
        }
        if (dryRunTasks.length > 0) {
          console.log();
          console.log(
            `  ${chalk.cyan('Would delete:')} ${dryRunTasks.length} tasks folder(s) (${formatSize(dryRunTasks.reduce((sum, s) => sum + s.size, 0))})`
          );
        }
        return;
      }

      // Confirmation prompt (also in interactive mode)
      if (!options.force) {
        if (!process.stdout.isTTY) {
          logger.error('Confirmation requires a TTY. Use -f to skip confirmation.');
          return;
        }
        console.log();
        const action = options.noTrash ? 'permanently delete' : 'move to trash';
        const { confirmed } = await inquirer.prompt<{ confirmed: boolean }>([
          {
            type: 'confirm',
            name: 'confirmed',
            message: `${action} ${sessionsToClean.length} session(s) (${formatSize(cleanSize)})?`,
            default: false,
          },
        ]);

        if (!confirmed) {
          logger.info('Cancelled.');
          return;
        }
      }

      // Execute cleanup
      const cleanSpinner = ora('Cleaning orphaned sessions...').start();

      const cleaner = new Cleaner();
      const cleanResult = await cleaner.clean(sessionsToClean, {
        dryRun: false,
        useTrash: !options.noTrash,
      });

      cleanSpinner.stop();

      // Output results
      console.log();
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

        const summary =
          parts.length > 0
            ? parts.join(' + ')
            : `${cleanResult.deletedCount} item(s)`;
        logger.success(
          `${action}: ${summary} (${formatSize(cleanResult.totalSizeDeleted)})`
        );
      }

      if (cleanResult.alreadyGoneCount > 0 && options.verbose) {
        logger.info(
          `Skipped ${cleanResult.alreadyGoneCount} already-deleted item(s)`
        );
      }

      if (cleanResult.configEntriesRemoved > 0) {
        logger.success(
          `Removed ${cleanResult.configEntriesRemoved} config entry(ies) from ~/.claude.json`
        );
        if (cleanResult.backupPath) {
          logger.info(`Backup saved to: ${tildify(cleanResult.backupPath)}`);
        }
      }

      if (cleanResult.errors.length > 0) {
        logger.error(`Failed to delete ${cleanResult.errors.length} item(s)`);
        if (options.verbose) {
          for (const err of cleanResult.errors) {
            console.log(chalk.red(`  ${tildify(err.sessionPath)}: ${err.error.message}`));
          }
        }
      }
    } catch (error) {
      spinner.fail('Clean failed');
      logger.error(
        error instanceof Error ? error.message : 'Unknown error occurred'
      );
      process.exit(1);
    }
  });
