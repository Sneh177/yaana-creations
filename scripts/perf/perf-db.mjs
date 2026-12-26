// The one place that decides which database the performance scripts may touch: DATABASE_URL from .env with the name yaana_perf
// (or PERF_DATABASE). Anything not on this computer, or not ending in _perf, is refused: fill.mjs empties the database.
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const root = fileURLToPath(new URL('../..', import.meta.url));
export function perfUrl() {
  if (!process.env.DATABASE_URL && existsSync(`${root}/.env`)) process.loadEnvFile(`${root}/.env`);
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set');
  const url = new URL(process.env.DATABASE_URL), name = process.env.PERF_DATABASE ?? 'yaana_perf';
  if (!/^[a-z0-9_]+_perf$/.test(name)) throw new Error(`Refusing: database "${name}" does not end in _perf`);
  if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) throw new Error('Refusing: not a database on this computer');
  url.pathname = `/${name}`;
  return url;
}
