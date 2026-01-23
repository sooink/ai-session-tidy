import { Command } from 'commander';

import { scanCommand } from './commands/scan.js';
import { cleanCommand } from './commands/clean.js';
import { watchCommand } from './commands/watch.js';
import { listCommand } from './commands/list.js';
import { configCommand } from './commands/config.js';
import { getAppVersion } from './utils/config.js';

export const cli = new Command()
  .name('ai-session-tidy')
  .description(
    'CLI tool that detects and cleans orphaned session data from AI coding tools'
  )
  .version(getAppVersion());

cli.addCommand(scanCommand, { isDefault: true });
cli.addCommand(cleanCommand);
cli.addCommand(watchCommand);
cli.addCommand(listCommand);
cli.addCommand(configCommand);
