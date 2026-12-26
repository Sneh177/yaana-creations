// Prepares an EMPTY database for a real shop: creates the tables, checks the protections and proves there is no data in it (no demo rows).
// It never deletes or changes data: a database that already has rows is refused before anything is touched.
// The site gets its own restricted database user: it can read and write rows, but cannot switch off the history protection or drop or empty a table.
// Usage: set PRODUCTION_DATABASE_URL (the owner of the database), then npm run db:production   (guide: docs/PRODUCTION_SETUP.md)
// Later versions: npm run db:production -- --update   (database in use: only new migrations and the database users' rights)
// Backups: npm run db:production -- --backup-user   (makes the read-only user for ops/backup, or gives it a new password)
import { execSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';

const stop = (m) => { console.error(`STOPPED: ${m}`); process.exit(1); };
const backupUser = process.argv.includes('--backup-user'), update = backupUser || process.argv.includes('--update');
const url = process.env.PRODUCTION_DATABASE_URL; // its own name, so the development database in .env can never be meant by accident
if (!url) stop('PRODUCTION_DATABASE_URL is not set. Nothing was changed.');
const where = (() => { try { const u = new URL(url); return `${u.pathname.slice(1)} on ${u.hostname}`; } catch { return stop('PRODUCTION_DATABASE_URL is not a valid address.'); } })();
console.log(`Database: ${where}`);

const query = async (sql) => { const c = new pg.Client({ connectionString: url }); await c.connect(); try { return (await c.query(sql)).rows; } finally { await c.end(); } };
const tables = async () => (await query(`SELECT c.relname AS name, c.relrowsecurity AS rls FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p') ORDER BY 1`)).filter((t) => t.name !== '_prisma_migrations');
const filled = async (list) => list.length ? (await query(list.map((t) => `SELECT '${t.name.replace(/'/g, "''")}' AS name, EXISTS (SELECT 1 FROM public."${t.name.replace(/"/g, '""')}") AS has`).join(' UNION ALL '))).filter((r) => r.has).map((r) => r.name) : [];

/** Triggers the migrations leave behind, as "Table.trigger". */
function expectedTriggers() {
  const set = new Set();
  for (const d of readdirSync('prisma/migrations', { withFileTypes: true }).filter((x) => x.isDirectory()).map((x) => x.name).sort()) {
    const sql = readFileSync(join('prisma/migrations', d, 'migration.sql'), 'utf8').replace(/--.*$/gm, '');
    for (const m of sql.matchAll(/(CREATE|DROP)(?: CONSTRAINT)? TRIGGER (?:IF EXISTS )?"?(\w+)"?[^;]*?\bON "?(\w+)"?/g)) { if (m[1] === 'CREATE') set.add(`${m[3]}.${m[2]}`); else set.delete(`${m[3]}.${m[2]}`); }
  }
  return set;
}

try {
  const used = await filled(await tables());
  if (update && !used.length) stop('this database is empty. Run it without --update.');
  if (used.length && !update) stop(`this database already has data in: ${used.join(', ')}. Nothing was changed. Use a new, empty database.`);
} catch (e) { stop(`cannot read the database (${e.code ?? e.message}). Nothing was changed.`); }

try { execSync('npx prisma migrate deploy', { stdio: 'pipe', env: { ...process.env, DATABASE_URL: url } }); }
catch (e) { stop(`the tables could not be created.\n${String(e.stderr || e.stdout || '').replaceAll(url, '<database address>').slice(-1500)}`); }

// The site's own user. Policies are needed because row-level security is on for every table.
const id = (n) => `"${n.replaceAll('"', '""')}"`, app = `${decodeURIComponent(new URL(url).pathname.slice(1)).slice(0, 50)}_app`, password = randomBytes(24).toString('hex');
const copier = app.replace(/_app$/, '_backup'), copierPassword = randomBytes(24).toString('hex'); let made = false;
try {
  const [found] = await query(`SELECT 1 FROM pg_roles WHERE rolname = '${app.replaceAll("'", "''")}'`);
  const [saver] = await query(`SELECT 1 FROM pg_roles WHERE rolname = '${copier.replaceAll("'", "''")}'`);
  made = !found; // after a restore into a new database project
  const list = await tables();
  await query(['BEGIN',
    ...(update && found ? [] : [`${found ? 'ALTER' : 'CREATE'} ROLE ${id(app)} LOGIN PASSWORD '${password}'`, `CREATE SCHEMA IF NOT EXISTS yc_scratch`]), // yc_scratch: only for the hosting smoke test
    `REVOKE CREATE ON SCHEMA public FROM PUBLIC`, `GRANT USAGE ON SCHEMA public TO ${id(app)}`, `GRANT USAGE, CREATE ON SCHEMA yc_scratch TO ${id(app)}`,
    ...list.flatMap((t) => [`GRANT SELECT, INSERT, UPDATE, DELETE ON public.${id(t.name)} TO ${id(app)}`, `DROP POLICY IF EXISTS yc_app ON public.${id(t.name)}`, `CREATE POLICY yc_app ON public.${id(t.name)} TO ${id(app)} USING (true) WITH CHECK (true)`]),
    // the backup user reads every row and changes nothing
    ...(backupUser || saver ? [...(backupUser ? [`${saver ? 'ALTER' : 'CREATE'} ROLE ${id(copier)} LOGIN PASSWORD '${copierPassword}'`] : []), `GRANT USAGE ON SCHEMA public TO ${id(copier)}`, `GRANT SELECT ON ALL TABLES IN SCHEMA public TO ${id(copier)}`, `GRANT SELECT ON ALL SEQUENCES IN SCHEMA public TO ${id(copier)}`,
      ...list.flatMap((t) => [`DROP POLICY IF EXISTS yc_backup ON public.${id(t.name)}`, `CREATE POLICY yc_backup ON public.${id(t.name)} FOR SELECT TO ${id(copier)} USING (true)`])] : []),
    `GRANT SELECT ON public._prisma_migrations TO ${id(app)}`, `GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ${id(app)}`, 'COMMIT'].join(';\n'));
} catch (e) { stop(`the site's database user could not be prepared (${e.code ?? ''} ${e.message}). The address must be the database owner's, with the right to create users.`); }

const after = await tables(), have = new Set((await query(`SELECT c.relname || '.' || t.tgname AS t FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid WHERE NOT t.tgisinternal AND t.tgenabled = 'O'`)).map((r) => r.t));
const [role] = await query(`SELECT r.rolsuper OR r.rolbypassrls OR r.rolcreaterole OR r.rolcreatedb OR has_schema_privilege(r.oid, 'public', 'CREATE')
  OR EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.member = r.oid)
  OR EXISTS (SELECT 1 FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND (c.relowner = r.oid OR (c.relkind = 'r' AND has_table_privilege(r.oid, c.oid, 'TRUNCATE, TRIGGER, REFERENCES')))) AS strong
  FROM pg_roles r WHERE r.rolname = '${app.replaceAll("'", "''")}'`);
const missing = [...expectedTriggers()].filter((t) => !have.has(t)), open = after.filter((t) => !t.rls).map((t) => t.name), rows = await filled(after);
const checks = [
  [`${after.length} tables created`, after.length > 0],
  ...(update ? [] : [['every table is empty: no demo or test data', rows.length === 0, rows.join(', ')]]),
  [`history protection is on (${expectedTriggers().size} triggers)`, missing.length === 0, missing.join(', ')],
  ['row-level security is on for every table', open.length === 0, open.join(', ')],
  [`the site's database user (${app}) cannot change tables or switch off protections`, role?.strong === false],
];
for (const [name, ok, detail] of checks) console.log(`${ok ? 'OK  ' : 'FAIL'}  ${name}${ok || !detail ? '' : `: ${detail}`}`);
if (checks.some((c) => !c[1])) stop('do not use this database yet; see FAIL above.');
const address = (user, pass) => { const u = new URL(url); u.username = encodeURIComponent(user); u.password = pass; return u.href; }, site = { href: address(app, password) };
if (update) {
  if (made) console.log(`\nA new user was made for the site. Set this in the hosting settings (secret):\n     DATABASE_URL=${site.href}`);
  if (backupUser) console.log(`\nRead-only address for the backup (secret):\n     BACKUP_URL=${address(copier, copierPassword)}`);
  else console.log('\nThe database is up to date. Now publish the new version.');
  process.exit(0);
}
console.log(`
The database is ready and empty. Next:
  1. In the hosting settings set these two (secret: do not share them or save them in the project):
     DATABASE_URL=${site.href}
     SETUP_TOKEN=${randomBytes(24).toString('base64url')}
     This address is the site's own restricted user. Keep the owner's address for updates and backups only.
  2. Open https://<your site>/setup, enter the code, the shop name and the first Admin.
  3. Remove SETUP_TOKEN from the hosting settings.`);
