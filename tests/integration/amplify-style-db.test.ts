// A database built the way Amplify builds it: the migration .sql files applied directly, so Prisma's
// "_prisma_migrations" table does not exist. Dashboard info and the smoke test must still work.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaClient } from '@/generated/prisma/client';
import { dbInfo, runSmokeTest } from '@/server/services/system';
import '../helpers'; // loads .env

const base = new URL(process.env.TEST_DATABASE_URL!);
const name = `yaana_sqlonly_${Date.now()}`;
const adminUrl = Object.assign(new URL(base.href), { pathname: '/postgres' }).href;
const scratchUrl = Object.assign(new URL(base.href), { pathname: `/${name}` }).href;
let db: PrismaClient;

beforeAll(async () => {
  const admin = new pg.Client({ connectionString: adminUrl });
  await admin.connect(); await admin.query(`CREATE DATABASE "${name}"`); await admin.end();
  const c = new pg.Client({ connectionString: scratchUrl });
  await c.connect();
  for (const d of readdirSync('prisma/migrations', { withFileTypes: true }).filter((x) => x.isDirectory()).map((x) => x.name).sort()) {
    await c.query(readFileSync(join('prisma/migrations', d, 'migration.sql'), 'utf8'));
  }
  await c.end();
  db = new PrismaClient({ adapter: new PrismaPg({ connectionString: scratchUrl, max: 10 }) });
});

afterAll(async () => {
  await db?.$disconnect();
  const admin = new pg.Client({ connectionString: adminUrl });
  await admin.connect(); await admin.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`); await admin.end();
});

describe('database without Prisma migration history (Amplify-style)', () => {
  it('has no _prisma_migrations table (precondition)', async () => {
    const [r] = await db.$queryRaw<{ t: string | null }[]>`SELECT to_regclass('public._prisma_migrations')::text AS t`;
    expect(r?.t).toBeNull();
  });
  it('dbInfo works and reports the migration count as unknown', async () => {
    const info = await dbInfo(db);
    expect(info.version).toMatch(/PostgreSQL/);
    expect(info.migrations).toBeNull();
  });
  it('the smoke test passes', async () => {
    const r = await runSmokeTest(db, 20);
    expect(r.checks.filter((c) => !c.ok)).toEqual([]);
  });
});
