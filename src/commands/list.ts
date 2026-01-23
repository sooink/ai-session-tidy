import { Command } from 'commander';
import Table from 'cli-table3';
import chalk from 'chalk';

import { logger } from '../utils/logger.js';
import { formatSize } from '../utils/size.js';
import {
  createAllScanners,
  getAvailableScanners,
} from '../scanners/index.js';
import {
  getClaudeProjectsDir,
  getCursorWorkspaceDir,
} from '../utils/paths.js';

interface ListOptions {
  verbose?: boolean;
}

export const listCommand = new Command('list')
  .description('List detected AI coding tools and their data locations')
  .option('-v, --verbose', 'Show detailed information')
  .action(async (options: ListOptions) => {
    const allScanners = createAllScanners();
    const availableScanners = await getAvailableScanners(allScanners);

    console.log();
    console.log(chalk.bold('AI Coding Tools Status:'));
    console.log();

    const table = new Table({
      head: [
        chalk.cyan('Tool'),
        chalk.cyan('Status'),
        chalk.cyan('Data Location'),
      ],
      style: { head: [] },
    });

    const toolLocations: Record<string, string> = {
      'claude-code': getClaudeProjectsDir(),
      cursor: getCursorWorkspaceDir(),
    };

    for (const scanner of allScanners) {
      const isAvailable = availableScanners.some((s) => s.name === scanner.name);
      const status = isAvailable
        ? chalk.green('Available')
        : chalk.dim('Not found');
      const location = toolLocations[scanner.name] || 'Unknown';

      table.push([scanner.name, status, isAvailable ? location : chalk.dim(location)]);
    }

    console.log(table.toString());

    // Additional info (verbose)
    if (options.verbose && availableScanners.length > 0) {
      console.log();
      console.log(chalk.bold('Tool Details:'));
      console.log();

      for (const scanner of availableScanners) {
        console.log(chalk.cyan(`${scanner.name}:`));

        switch (scanner.name) {
          case 'claude-code':
            console.log('  Session format: Encoded project path directories');
            console.log('  Path encoding: /path/to/project → -path-to-project');
            break;
          case 'cursor':
            console.log('  Session format: Hash-named directories with workspace.json');
            console.log('  Project info: Stored in workspace.json "folder" field');
            break;
        }
        console.log();
      }
    }

    // Summary
    console.log(
      chalk.dim(
        `${availableScanners.length} of ${allScanners.length} tools detected on this system.`
      )
    );
  });
