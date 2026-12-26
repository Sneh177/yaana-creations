// Is the shop laptop's hourly backup working (D-049)? scripts/shop.mjs writes the status file; elsewhere there is none and nothing is shown.
import { readFile } from 'node:fs/promises';

const LATE = 3 * 3_600_000;
export function backupWarning(s: { savedAt?: string | null; copiedAt?: string | null; copy?: boolean } | null, now = Date.now()): string | null {
  const old = (at?: string | null) => !at || now - Date.parse(at) > LATE;
  if (!s || old(s.savedAt)) return 'Backups are not working. Please call your support person today.';
  if (!s.copy) return 'Backups are kept only on this laptop. Connect Google Drive, or everything is lost if the laptop breaks.';
  return old(s.copiedAt) ? 'Backups are not reaching Google Drive. Check that Google Drive is open and signed in on this laptop.' : null;
}

export async function readBackupWarning(file = process.env.SHOP_BACKUP_STATUS): Promise<string | null> {
  if (!file || process.uptime() < 60) return null; // the first backup after switching on needs a moment
  try { return backupWarning(JSON.parse(await readFile(/* turbopackIgnore: true */ file, 'utf8'))); } catch { return backupWarning(null); }
}
