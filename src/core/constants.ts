/**
 * System folders to ignore when watching (macOS)
 * These are hidden folders that should never be monitored
 */
export const IGNORED_SYSTEM_PATTERNS: RegExp[] = [
  // All hidden folders (starting with .)
  /(^|[/\\])\../,

  // macOS user folders (not project directories)
  /\/Library(\/|$)/,
  /\/Applications(\/|$)/,
  /\/Music(\/|$)/,
  /\/Movies(\/|$)/,
  /\/Pictures(\/|$)/,
  /\/Downloads(\/|$)/,
  /\/Documents(\/|$)/,
  /\/Desktop(\/|$)/,
  /\/Public(\/|$)/,

  // Development folders
  /node_modules(\/|$)/,
];
