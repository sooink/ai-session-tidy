import { readdir, stat } from 'fs/promises';
import { join } from 'path';

const UNITS = ['B', 'KB', 'MB', 'GB', 'TB'] as const;

/**
 * Format byte size to human-readable format
 */
export function formatSize(bytes: number): string {
  if (bytes <= 0) return '0 B';

  let size = bytes;
  let unitIndex = 0;

  while (size >= 1024 && unitIndex < UNITS.length - 1) {
    size /= 1024;
    unitIndex++;
  }

  if (unitIndex === 0) {
    return `${Math.floor(size)} ${UNITS[unitIndex]}`;
  }

  return `${size.toFixed(1)} ${UNITS[unitIndex]}`;
}

/**
 * Recursively calculate total size of a directory
 */
export async function getDirectorySize(dirPath: string): Promise<number> {
  try {
    const entries = await readdir(dirPath, { withFileTypes: true });
    let totalSize = 0;

    for (const entry of entries) {
      const fullPath = join(dirPath, entry.name);

      if (entry.isDirectory()) {
        totalSize += await getDirectorySize(fullPath);
      } else if (entry.isFile()) {
        const fileStat = await stat(fullPath);
        totalSize += fileStat.size;
      }
    }

    return totalSize;
  } catch {
    return 0;
  }
}
