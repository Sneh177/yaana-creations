// The shop laptop's automatic backup: one checked file every hour, a copy in the cloud folder, and old ones cleared away.
// Only files named yaana-auto-… are ever removed; backups made by hand stay.
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { join } from 'node:path';
import { exe, pgConn } from './restore-compare.mjs';

const HOUR = 3_600_000, NAME = /^yaana-auto-(\d{4}-\d{2}-\d{2})_(\d{2})-(\d{2})\.dump$/, call = promisify(execFile);
const read = (file) => { try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return {}; } };
/** Every hour after the last good one; after a failure again in ten minutes. */
export const isDue = (status, lastTry, now = Date.now()) => now - lastTry >= 10 * 60_000 && now - Date.parse(read(status).savedAt ?? 0) >= HOUR;

/** Keeps every backup of the newest two days that have any, then the last one of each day, 60 days in all. Returns the names to remove. */
export function oldOnes(names) {
  const days = Map.groupBy(names.filter((n) => NAME.test(n)).sort().reverse(), (n) => NAME.exec(n)[1]);
  return [...days.values()].flatMap((list, i) => (i < 2 ? [] : i < 60 ? list.slice(1) : list));
}
const clear = (folder) => { for (const n of oldOnes(readdirSync(folder))) rmSync(join(folder, n), { force: true }); };

export async function backup({ folder, status, copyTo, url, now = new Date() }) {
  mkdirSync(folder, { recursive: true });
  const p = (n) => String(n).padStart(2, '0'), name = `yaana-auto-${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}_${p(now.getHours())}-${p(now.getMinutes())}.dump`;
  const file = join(folder, name), part = `${file}.part`, was = read(status), c = pgConn(url), opts = { env: c.env, windowsHide: true, maxBuffer: 64 * 1024 * 1024 };
  const result = { savedAt: was.savedAt ?? null, copiedAt: was.copiedAt ?? null, copy: !!copyTo, error: null };
  try {
    await call(exe('pg_dump'), ['--format=custom', '--no-owner', '--no-privileges', `--file=${part}`, c.dbname], opts);
    if (!(await call(exe('pg_restore'), ['--list', part], opts)).stdout.includes('TABLE DATA public Invoice ')) throw new Error('the backup file is not complete');
    renameSync(part, file); result.savedAt = now.toISOString(); clear(folder);
  } catch (e) {
    rmSync(part, { force: true }); result.error = `not saved: ${String(e.stderr || e.message).trim().split('\n').pop().slice(0, 300)}`;
  }
  if (!result.error && copyTo) {
    try {
      if (!existsSync(copyTo)) throw new Error('the cloud folder was not found'); // never create it: a missing Google Drive must not look like success
      copyFileSync(file, join(copyTo, `${name}.part`)); renameSync(join(copyTo, `${name}.part`), join(copyTo, name)); result.copiedAt = now.toISOString(); clear(copyTo);
    } catch (e) { result.error = `not copied: ${e.message}`; }
  }
  writeFileSync(`${status}.part`, JSON.stringify(result)); renameSync(`${status}.part`, status);
  return { ...result, file };
}
