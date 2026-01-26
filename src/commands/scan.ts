import { Command } from 'commander';
import Table from 'cli-table3';
import ora from 'ora';
import chalk from 'chalk';

import { logger } from '../utils/logger.js';
import { formatSize } from '../utils/size.js';
import { tildify } from '../utils/paths.js';
import {
  createAllScanners,
  getAvailableScanners,
  runAllScanners,
} from '../scanners/index.js';
import type { ScanResult } from '../scanners/types.js';

interface ScanOptions {
  verbose?: boolean;
  json?: boolean;
}

function formatTokens(count?: number): string {
  if (!count) return '0';
  if (count >= 1000000) return `${(count / 1000000).toFixed(1)}M`;
  if (count >= 1000) return `${(count / 1000).toFixed(0)}K`;
  return count.toString();
}

export const scanCommand = new Command('scan')
  .description('Scan for orphaned session data from AI coding tools')
  .option('-v, --verbose', 'Enable verbose output')
  .option('--json', 'Output results as JSON')
  .action(async (options: ScanOptions) => {
    const spinner = ora('Scanning for orphaned sessions...').start();

    try {
      const allScanners = createAllScanners();
      const availableScanners = await getAvailableScanners(allScanners);

      if (availableScanners.length === 0) {
        spinner.warn('No AI coding tools detected on this system.');
        return;
      }

      if (options.verbose) {
        spinner.text = `Found ${availableScanners.length} tools: ${availableScanners.map((s) => s.name).join(', ')}`;
      }

      const results = await runAllScanners(availableScanners);
      spinner.stop();

      if (options.json) {
        outputJson(results);
      } else {
        outputTable(results, options.verbose);
      }
    } catch (error) {
      spinner.fail('Scan failed');
      logger.error(
        error instanceof Error ? error.message : 'Unknown error occurred'
      );
      process.exit(1);
    }
  });

function outputJson(results: ScanResult[]): void {
  const allSessions = results.flatMap((r) => r.sessions);
  const output = {
    totalSessions: allSessions.length,
    totalSize: results.reduce((sum, r) => sum + r.totalSize, 0),
    results: results.map((r) => ({
      tool: r.toolName,
      sessionCount: r.sessions.length,
      totalSize: r.totalSize,
      scanDuration: r.scanDuration,
      sessions: r.sessions,
    })),
  };
  console.log(JSON.stringify(output, null, 2));
}

function outputTable(results: ScanResult[], verbose?: boolean): void {
  const allSessions = results.flatMap((r) => r.sessions);
  const folderSessions = allSessions.filter((s) => s.type === 'session' || s.type === undefined);
  const configEntries = allSessions.filter((s) => s.type === 'config');
  const sessionEnvEntries = allSessions.filter((s) => s.type === 'session-env');
  const todosEntries = allSessions.filter((s) => s.type === 'todos');
  const fileHistoryEntries = allSessions.filter((s) => s.type === 'file-history');
  const tasksEntries = allSessions.filter((s) => s.type === 'tasks');
  const totalSize = results.reduce((sum, r) => sum + r.totalSize, 0);

  if (allSessions.length === 0) {
    logger.success('No orphaned sessions found.');
    return;
  }

  console.log();

  // Summary message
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
  console.log();

  // Summary by tool
  const summaryTable = new Table({
    head: [
      chalk.cyan('Tool'),
      chalk.cyan('Sessions'),
      chalk.cyan('Config'),
      chalk.cyan('Env'),
      chalk.cyan('Todos'),
      chalk.cyan('History'),
      chalk.cyan('Tasks'),
      chalk.cyan('Size'),
      chalk.cyan('Scan Time'),
    ],
    style: { head: [] },
  });

  for (const result of results) {
    if (result.sessions.length > 0) {
      const folders = result.sessions.filter((s) => s.type === 'session' || s.type === undefined).length;
      const configs = result.sessions.filter((s) => s.type === 'config').length;
      const envs = result.sessions.filter((s) => s.type === 'session-env').length;
      const todos = result.sessions.filter((s) => s.type === 'todos').length;
      const histories = result.sessions.filter((s) => s.type === 'file-history').length;
      const tasks = result.sessions.filter((s) => s.type === 'tasks').length;
      summaryTable.push([
        result.toolName,
        folders > 0 ? String(folders) : '-',
        configs > 0 ? String(configs) : '-',
        envs > 0 ? String(envs) : '-',
        todos > 0 ? String(todos) : '-',
        histories > 0 ? String(histories) : '-',
        tasks > 0 ? String(tasks) : '-',
        formatSize(result.totalSize),
        `${result.scanDuration.toFixed(0)}ms`,
      ]);
    }
  }

  console.log(summaryTable.toString());

  // Detailed info (verbose)
  if (verbose && allSessions.length > 0) {
    // Session folders
    if (folderSessions.length > 0) {
      console.log();
      console.log(chalk.bold('Session Folders:'));
      console.log();

      for (const session of folderSessions) {
        const projectName = session.projectPath.split('/').pop() || session.projectPath;
        console.log(
          `  ${chalk.cyan(`[${session.toolName}]`)} ${chalk.white(projectName)} ${chalk.dim(`(${formatSize(session.size)})`)}`
        );
        console.log(`    ${chalk.dim('→')} ${tildify(session.projectPath)}`);
        console.log(`    ${chalk.dim('Modified:')} ${session.lastModified.toLocaleDateString()}`);
        console.log();
      }
    }

    // Config entries
    if (configEntries.length > 0) {
      console.log();
      console.log(chalk.bold('Config Entries (~/.claude.json):'));
      console.log();

      for (const entry of configEntries) {
        const projectName = entry.projectPath.split('/').pop() || entry.projectPath;
        console.log(
          `  ${chalk.yellow('[config]')} ${chalk.white(projectName)}`
        );
        console.log(`    ${chalk.dim('→')} ${tildify(entry.projectPath)}`);
        if (entry.configStats?.lastCost) {
          const cost = `$${entry.configStats.lastCost.toFixed(2)}`;
          const inTokens = formatTokens(entry.configStats.lastTotalInputTokens);
          const outTokens = formatTokens(entry.configStats.lastTotalOutputTokens);
          console.log(`    ${chalk.dim(`Cost: ${cost} | Tokens: ${inTokens} in / ${outTokens} out`)}`);
        }
        console.log();
      }
    }

    // Session Env (empty folders)
    if (sessionEnvEntries.length > 0) {
      console.log();
      console.log(chalk.bold('Empty Session Env Folders:'));
      console.log();

      for (const entry of sessionEnvEntries) {
        const folderName = entry.sessionPath.split('/').pop() || entry.sessionPath;
        console.log(
          `  ${chalk.green('[session-env]')} ${chalk.white(folderName)} ${chalk.dim('(empty)')}`
        );
        console.log(`    ${chalk.dim('→')} ${tildify(entry.sessionPath)}`);
        console.log();
      }
    }

    // Todos
    if (todosEntries.length > 0) {
      console.log();
      console.log(chalk.bold('Orphaned Todos:'));
      console.log();

      for (const entry of todosEntries) {
        const fileName = entry.sessionPath.split('/').pop() || entry.sessionPath;
        console.log(
          `  ${chalk.magenta('[todos]')} ${chalk.white(fileName)} ${chalk.dim(`(${formatSize(entry.size)})`)}`
        );
        console.log(`    ${chalk.dim('→')} ${tildify(entry.sessionPath)}`);
        console.log();
      }
    }

    // File history
    if (fileHistoryEntries.length > 0) {
      console.log();
      console.log(chalk.bold('Orphaned File History:'));
      console.log();

      for (const entry of fileHistoryEntries) {
        const folderName = entry.sessionPath.split('/').pop() || entry.sessionPath;
        console.log(
          `  ${chalk.blue('[file-history]')} ${chalk.white(folderName)} ${chalk.dim(`(${formatSize(entry.size)})`)}`
        );
        console.log(`    ${chalk.dim('→')} ${tildify(entry.sessionPath)}`);
        console.log();
      }
    }

    // Tasks
    if (tasksEntries.length > 0) {
      console.log();
      console.log(chalk.bold('Orphaned Tasks:'));
      console.log();

      for (const entry of tasksEntries) {
        const folderName = entry.sessionPath.split('/').pop() || entry.sessionPath;
        console.log(
          `  ${chalk.cyan('[tasks]')} ${chalk.white(folderName)} ${chalk.dim(`(${formatSize(entry.size)})`)}`
        );
        console.log(`    ${chalk.dim('→')} ${tildify(entry.sessionPath)}`);
        console.log();
      }
    }

  }

  console.log();
  console.log(
    chalk.dim('Run "ai-session-tidy clean" to remove orphaned sessions.')
  );
}
