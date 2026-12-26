// Backup: pg_dump (custom format) of BACKUP_DATABASE_URL, else DATABASE_URL, into backups/ (gitignored). Usage: npm run db:backup [-- <file>]
// For the hosted database use `aws amplifygen3 db dump` instead (docs/HOSTING_AMPLIFY.md §5).
import { existsSync, mkdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { runPg } from './restore-compare.mjs';

if (existsSync('.env')) process.loadEnvFile('.env');
const url = process.env.BACKUP_DATABASE_URL || process.env.DATABASE_URL; // a real shop's site user may not read the whole database
if (!url) { console.error('DATABASE_URL is not set'); process.exit(1); }
mkdirSync('backups', { recursive: true });
const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
const file = process.argv[2] || join('backups', `yaana-${stamp}.dump`);
// password via PGPASSWORD, not on the command line (L12)
runPg('pg_dump', ['--format=custom', '--no-owner', '--no-privileges', `--file=${file}`], url, { stdio: 'inherit' });
console.log(`Backup written: ${file} (${statSync(file).size} bytes)`);
