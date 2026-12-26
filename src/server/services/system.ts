import { randomUUID } from 'node:crypto';
// Database health and the hosting smoke test (HOSTING_AMPLIFY §8 / TESTING_STRATEGY §5a).
// Framework-free (takes the client) so the same checks run in integration tests locally and on a deployed server.
import type { PrismaClient } from '@/generated/prisma/client';

export async function dbInfo(db: PrismaClient) {
  const [v] = await db.$queryRaw<{ version: string; now: Date }[]>`SELECT version() AS version, now() AS now`;
  // Prisma's history table exists only where `prisma migrate` ran; Amplify applies the SQL files directly (no table).
  const [t] = await db.$queryRaw<{ t: string | null }[]>`SELECT to_regclass('public._prisma_migrations')::text AS t`;
  let migrations: number | null = null;
  if (t?.t) {
    const [m] = await db.$queryRaw<{ n: bigint }[]>`SELECT count(*) AS n FROM "_prisma_migrations" WHERE finished_at IS NOT NULL`;
    migrations = Number(m?.n ?? 0);
  }
  return { version: v?.version ?? 'unknown', serverTime: v?.now, migrations };
}

/** Admin dashboard database status (H4): never throws, so a down database shows as "Not reachable". */
export async function dbStatus(db: PrismaClient) {
  try { return { up: true as const, ...(await dbInfo(db)) }; } catch { return { up: false as const }; }
}

export interface SmokeReport { ok: boolean; checks: { name: string; ok: boolean; detail: string }[] }

/** Proves transactions, rollback, row locking and table lock-down on whatever database `db` points at.
 *  Uses a scratch table that it drops at the end; touches no business data. */
export async function runSmokeTest(db: PrismaClient, parallel = 20): Promise<SmokeReport> {
  const checks: SmokeReport['checks'] = [];
  const add = (name: string, ok: boolean, detail: string) => checks.push({ name, ok, detail });
  const name = `yc_smoke_${randomUUID().replaceAll('-', '')}`; // unique per run, so two runs cannot collide (L10)
  let T = `"${name}"`;
  try {
    const info = await dbInfo(db);
    // the live site's database user may create tables only in this schema (scripts/db-production.mjs)
    const [scratch] = await db.$queryRaw<{ s: string | null }[]>`SELECT to_regnamespace('yc_scratch')::text AS s`;
    if (scratch?.s) T = `yc_scratch.${T}`;
    add('Database reachable', true, info.version.split(',')[0] ?? info.version);

    await db.$executeRawUnsafe(`DROP TABLE IF EXISTS ${T}`);
    await db.$executeRawUnsafe(`CREATE TABLE ${T} (id int PRIMARY KEY, n int NOT NULL)`);
    await db.$executeRawUnsafe(`INSERT INTO ${T} VALUES (0, 0)`);

    // 1. A failing transaction saves nothing (forced unique-key violation after a good insert)
    let failed = false;
    try {
      await db.$transaction(async (tx) => {
        await tx.$executeRawUnsafe(`INSERT INTO ${T} VALUES (1, 1)`);
        await tx.$executeRawUnsafe(`INSERT INTO ${T} VALUES (1, 2)`);
      });
    } catch { failed = true; }
    const [left] = await db.$queryRawUnsafe<{ c: bigint }[]>(`SELECT count(*) AS c FROM ${T} WHERE id = 1`);
    add('Rollback on error', failed && Number(left?.c) === 0, failed ? `duplicate key rejected; rows kept: ${left?.c}` : 'duplicate key was NOT rejected');

    // 2. Row locking: N parallel transactions each read-lock-increment one counter → N distinct values
    const got = await Promise.all(Array.from({ length: parallel }, () => db.$transaction(async (tx) => {
      const [r] = await tx.$queryRawUnsafe<{ n: number }[]>(`SELECT n FROM ${T} WHERE id = 0 FOR UPDATE`);
      await tx.$executeRawUnsafe(`UPDATE ${T} SET n = $1 WHERE id = 0`, (r?.n ?? 0) + 1);
      return (r?.n ?? 0) + 1;
    })));
    const distinct = new Set(got).size;
    add('SELECT … FOR UPDATE locking', distinct === parallel, `${parallel} parallel transactions → ${distinct} distinct numbers`);

    // 3. Every app table has row-level security on (closed to hosted data APIs, SEC-20)
    const open = await db.$queryRaw<{ relname: string }[]>`
      SELECT c.relname FROM pg_class c JOIN pg_namespace ns ON ns.oid = c.relnamespace
      WHERE ns.nspname = 'public' AND c.relkind = 'r' AND NOT c.relrowsecurity
        AND c.relname <> '_prisma_migrations' AND c.relname NOT LIKE 'yc\_smoke\_%'`; // skip scratch tables of this or a parallel run
    add('Tables locked (RLS on)', open.length === 0, open.length ? `open: ${open.map((o) => o.relname).join(', ')}` : 'all tables have RLS enabled');
  } catch (e) {
    add('Smoke test ran', false, e instanceof Error ? e.message : String(e));
  } finally {
    await db.$executeRawUnsafe(`DROP TABLE IF EXISTS ${T}`).catch(() => {});
  }
  return { ok: checks.every((c) => c.ok), checks };
}
