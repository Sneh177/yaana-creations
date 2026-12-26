// Restore drill: loads a backup into a throw-away database, compares it with the live database (row counts AND a
// checksum of every row, plus the schema), then drops it. Usage: npm run db:restore-check -- <backup file>
// Exit code 1 if anything differs. Session and LoginAttempt are compared by count only (the app writes them constantly).
import { existsSync } from 'node:fs';
import { adminQuery, compareDatabases, LIVE_TABLES, runPg, withDb } from './restore-compare.mjs';

if (existsSync('.env')) process.loadEnvFile('.env');
const file = process.argv[2];
const src = process.env.BACKUP_DATABASE_URL || process.env.DATABASE_URL; // a real shop's site user may not make a database
if (!file || !existsSync(file)) { console.error('Give the backup file: npm run db:restore-check -- backups/<file>.dump'); process.exit(1); }
if (!src) { console.error('DATABASE_URL is not set'); process.exit(1); }

const scratchName = `yaana_restore_check_${Date.now()}`;
const scratch = withDb(src, scratchName);
await adminQuery(src, `CREATE DATABASE "${scratchName}"`);
let ok = false;
try {
  runPg('pg_restore', ['--no-owner', '--no-privileges', '--exit-on-error', file], scratch, { stdio: 'inherit' });
  const { diffs, tables } = await compareDatabases(src, scratch);
  for (const d of diffs) console.log(`  DIFFERENT  ${d}`);
  ok = diffs.length === 0;
  console.log(ok
    ? `Restore check passed: ${tables} tables match the live database (every row's content; ${LIVE_TABLES.join(', ')} by count only).`
    : `Restore check FAILED: ${diffs.length} difference(s). If the app was in use after the backup was taken, live writes cause differences: take a fresh backup with the app idle and retry.`);
} catch (e) {
  console.error(`Restore check FAILED: ${e instanceof Error ? e.message : e}`);
} finally {
  await adminQuery(src, `DROP DATABASE IF EXISTS "${scratchName}"`);
}
process.exit(ok ? 0 : 1);
