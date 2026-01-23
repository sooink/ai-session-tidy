import { rm, access } from 'fs/promises';
import trash from 'trash';

/**
 * Check if path exists
 */
async function pathExists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

/**
 * Move file or directory to trash
 * @returns true if deleted, false if already gone
 */
export async function moveToTrash(path: string): Promise<boolean> {
  if (!(await pathExists(path))) {
    return false; // Already deleted - silent skip
  }

  await trash(path);
  return true;
}

/**
 * Permanently delete file or directory
 * @returns true if deleted, false if already gone
 */
export async function permanentDelete(path: string): Promise<boolean> {
  if (!(await pathExists(path))) {
    return false; // Already deleted - silent skip
  }

  await rm(path, { recursive: true, force: true });
  return true;
}
