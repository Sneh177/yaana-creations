// Backup/restore comparison used by db-restore-check.mjs and its self-test (H5, docs/PHASE6_PLAN.md §1).
// Per table: row count + md5 of every row's text (ordered), so a changed value fails, not only a changed count.
// Plus a schema-only dump comparison. PostgreSQL 18 writes a random \restrict / \unrestrict key into every dump: removed.
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const { Client } = require('pg');

export const BIN = process.env.PG_BIN || 'C:/Program Files/PostgreSQL/18/bin';
export const exe = (n) => join(BIN, process.platform === 'win32' ? `${n}.exe` : n);
// Tables the running app writes to all the time: compared by row count only, and named in the output
export const LIVE_TABLES = ['Session', 'LoginAttempt'];

/** pg tool arguments with the password moved to PGPASSWORD, so it never shows in the process list (L12). */
export function pgConn(url) {
  const u = new URL(url);
  const password = decodeURIComponent(u.password);
  u.password = '';
  return { dbname: `--dbname=${u.href}`, env: { ...process.env, PGPASSWORD: password } };
}

export function runPg(tool, args, url, opts = {}) {
  const c = pgConn(url);
  return execFileSync(exe(tool), [...args, c.dbname], { encoding: 'utf8', env: c.env, ...opts });
}

export async function fingerprint(url) {
  const db = new Client({ connectionString: url });
  await db.connect();
  try {
    const { rows: tables } = await db.query(`SELECT table_name AS t FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY table_name`);
    const out = {};
    for (const { t } of tables) {
      const q = LIVE_TABLES.includes(t)
        ? `SELECT count(*)::text AS n, 'count only' AS h FROM "${t}"`
        : `SELECT count(*)::text AS n, md5(coalesce(string_agg(x::text, '|' ORDER BY x::text), '')) AS h FROM "${t}" x`;
      const { rows: [r] } = await db.query(q); // any query error fails the whole check
      out[t] = `${r.n} rows, ${r.h}`;
    }
    return out;
  } finally {
    await db.end();
  }
}

export function schemaDump(url) {
  return runPg('pg_dump', ['--schema-only', '--no-owner', '--no-privileges'], url)
    .replace(/\r/g, '')
    .split('\n')
    .filter((l) => !/^\\(un)?restrict /.test(l))
    // comments and blank lines carry no schema (and differ e.g. when the public schema was re-created)
    .filter((l) => l.trim() !== '' && !l.startsWith('--'))
    .join('\n');
}

/** Compares two databases. Returns the list of differences (empty = identical). */
export async function compareDatabases(liveUrl, restoredUrl) {
  const [a, b] = await Promise.all([fingerprint(liveUrl), fingerprint(restoredUrl)]);
  const diffs = [];
  for (const t of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) {
    if (!(t in a)) diffs.push(`${t}: missing in the live database`);
    else if (!(t in b)) diffs.push(`${t}: missing in the restored copy`);
    else if (a[t] !== b[t]) diffs.push(`${t}: live ${a[t]} / restored ${b[t]}`);
  }
  if (schemaDump(liveUrl) !== schemaDump(restoredUrl)) diffs.push('schema differs (tables, columns, constraints, triggers or indexes)');
  return { diffs, tables: Object.keys(b).length, fingerprints: b };
}

/** A database URL on the same server with another database name. */
export const withDb = (url, name) => { const u = new URL(url); u.pathname = `/${name}`; return u.href; };

export async function adminQuery(url, sql) {
  const db = new Client({ connectionString: withDb(url, 'postgres') });
  await db.connect();
  try { await db.query(sql); } finally { await db.end(); }
}
