// Backup: pg_dump (custom format) of DATABASE_URL into backups/ (gitignored). Usage: npm run db:backup [-- <file>]
// For the hosted database use `aws amplifygen3 db dump` instead (docs/HOSTING_AMPLIFY.md §5).
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

if (existsSync('.env')) process.loadEnvFile('.env');
const BIN = process.env.PG_BIN || 'C:/Program Files/PostgreSQL/18/bin';
const url = process.env.DATABASE_URL;
if (!url) { console.error('DATABASE_URL is not set'); process.exit(1); }
mkdirSync('backups', { recursive: true });
const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
const file = process.argv[2] || join('backups', `yaana-${stamp}.dump`);
execFileSync(join(BIN, process.platform === 'win32' ? 'pg_dump.exe' : 'pg_dump'), ['--format=custom', '--no-owner', '--no-privileges', `--file=${file}`, `--dbname=${url}`], { stdio: 'inherit' });
console.log(`Backup written: ${file} (${statSync(file).size} bytes)`);
