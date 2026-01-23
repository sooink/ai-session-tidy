import type { Scanner, ScanResult } from './types.js';
import { ClaudeCodeScanner } from './claude-code.js';
import { CursorScanner } from './cursor.js';

export { ClaudeCodeScanner } from './claude-code.js';
export { CursorScanner } from './cursor.js';
export * from './types.js';

/**
 * Create all scanner instances
 */
export function createAllScanners(): Scanner[] {
  return [new ClaudeCodeScanner(), new CursorScanner()];
}

/**
 * Filter to available scanners only
 */
export async function getAvailableScanners(
  scanners: Scanner[]
): Promise<Scanner[]> {
  const results = await Promise.all(
    scanners.map(async (scanner) => ({
      scanner,
      available: await scanner.isAvailable(),
    }))
  );

  return results.filter((r) => r.available).map((r) => r.scanner);
}

/**
 * Run all scanners and merge results
 */
export async function runAllScanners(
  scanners: Scanner[]
): Promise<ScanResult[]> {
  return Promise.all(scanners.map((scanner) => scanner.scan()));
}
