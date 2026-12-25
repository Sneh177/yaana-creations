// Restore drill: loads a backup into a throw-away database, compares every table's row count with the source, then drops it.
// Usage: npm run db:restore-check -- <backup file>   (exit code 1 if anything differs)
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

if (existsSync('.env')) process.loadEnvFile('.env');
const BIN = process.env.PG_BIN || 'C:/Program Files/PostgreSQL/18/bin';
const exe = (n) => join(BIN, process.platform === 'win32' ? `${n}.exe` : n);
const file = process.argv[2];
const src = process.env.DATABASE_URL;
if (!file || !existsSync(file)) { console.error('Give the backup file: npm run db:restore-check -- backups/<file>.dump'); process.exit(1); }
if (!src) { console.error('DATABASE_URL is not set'); process.exit(1); }

const scratchName = `yaana_restore_check_${Date.now()}`;
const scratch = new URL(src); scratch.pathname = `/${scratchName}`;
const admin = new URL(src); admin.pathname = '/postgres';
const psql = (url, sql) => execFileSync(exe('psql'), ['-At', '-v', 'ON_ERROR_STOP=1', `--dbname=${url}`, '-c', sql], { encoding: 'utf8' });
// exact row count of every table in one query
const COUNTS = `SELECT table_name || '=' || (xpath('/row/c/text()', query_to_xml(format('SELECT count(*) AS c FROM %I.%I', table_schema, table_name), false, true, '')))[1]::text
  FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY table_name`;
const counts = (url) => Object.fromEntries(psql(url, COUNTS).trim().split('\n').filter(Boolean).map((l) => l.split('=')));

psql(admin.href, `CREATE DATABASE "${scratchName}"`);
let ok = false;
try {
  execFileSync(exe('pg_restore'), ['--no-owner', '--no-privileges', '--exit-on-error', `--dbname=${scratch.href}`, file], { stdio: 'inherit' });
  const a = counts(src), b = counts(scratch.href);
  const names = [...new Set([...Object.keys(a), ...Object.keys(b)])].sort();
  const diff = names.filter((n) => a[n] !== b[n]);
  const rows = names.reduce((s, n) => s + Number(b[n] ?? 0), 0);
  for (const n of diff) console.log(`  DIFFERENT  ${n}: live ${a[n] ?? '-'}, restored ${b[n] ?? '-'}`);
  ok = diff.length === 0;
  console.log(ok ? `Restore check passed: ${names.length} tables, ${rows} rows match the live database.` : `Restore check FAILED: ${diff.length} table(s) differ (data may have changed since the backup).`);
} finally {
  psql(admin.href, `DROP DATABASE IF EXISTS "${scratchName}"`);
}
process.exit(ok ? 0 : 1);
