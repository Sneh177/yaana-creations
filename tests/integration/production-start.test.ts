// A real shop starts on an empty database: npm run db:production, then /setup. No demo data, and never on a database in use.
import { spawnSync } from 'node:child_process';
import pg from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PrismaClient } from '@/generated/prisma/client';
import { completeSetup } from '@/server/auth/setup-service';
import { login } from '@/server/auth/auth-service';
import { reconcile } from '@/server/services/catalog';
import { runSmokeTest } from '@/server/services/system';
import '../helpers'; // loads .env

const base = new URL(process.env.TEST_DATABASE_URL!), name = `yaana_start_${Date.now()}`;
const at = (db: string) => Object.assign(new URL(base.href), { pathname: `/${db}` }).href, url = at(name);
// the owner of a hosted database may create users; the local test user may not, so the local administrator stands in
const ownerUrl = () => { const u = new URL(url); u.username = 'postgres'; u.password = process.env.DEV_DB_SUPERUSER_PASSWORD!; return u.href; };
const admin = async (sql: string) => { const c = new pg.Client({ connectionString: Object.assign(new URL(ownerUrl()), { pathname: '/postgres' }).href }); await c.connect(); await c.query(sql); await c.end(); };
const run = (target?: string, ...args: string[]) => { const { PRODUCTION_DATABASE_URL: _, ...env } = process.env; const r = spawnSync('node', ['scripts/db-production.mjs', ...args], { encoding: 'utf8', env: { ...env, ...(target && { PRODUCTION_DATABASE_URL: target }) } }); return { code: r.status, out: r.stdout + r.stderr }; };
beforeAll(() => admin(`CREATE DATABASE "${name}" OWNER "${base.username}"`));
afterAll(async () => { await admin(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`); await admin(`DROP ROLE IF EXISTS "${name}_app"`); await admin(`DROP ROLE IF EXISTS "${name}_backup"`); });

describe('clean production start', () => {
  it('needs its own address: never falls back to the development database', () => { const r = run(); expect(r.code).toBe(1); expect(r.out).toContain('PRODUCTION_DATABASE_URL is not set'); });
  it('prepares an empty database, first Admin signs in, and a database in use is refused untouched', async () => {
    expect(run(url).out).toContain('right to create users'); // the test user may not
    const first = run(ownerUrl()); expect(first.out).not.toContain('FAIL'); expect(first.code).toBe(0); expect(first.out).toContain('no demo or test data');
    expect(first.out).not.toContain(process.env.DEV_DB_SUPERUSER_PASSWORD); // never prints the database password
    const second = run(ownerUrl()); expect(second.code).toBe(0); // running it again while empty is harmless
    const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: /DATABASE_URL=(\S+)/.exec(second.out)![1]!, max: 5 }) }), token = /SETUP_TOKEN=(\S+)/.exec(second.out)![1]!;
    try {
      expect([await db.business.count(), await db.user.count(), await db.product.count(), await db.auditLog.count()]).toEqual([0, 0, 0, 0]);
      const input = { token, shopName: 'Real Shop', stateCode: '24', adminName: 'Owner', username: 'owner', password: 'Good-pass-123', confirm: 'Good-pass-123' };
      const { userId } = await completeSetup(db, input, { SETUP_TOKEN: token });
      await expect(completeSetup(db, { ...input, username: 'second' }, { SETUP_TOKEN: token })).rejects.toThrow('not available');
      expect(await db.user.findMany({ select: { id: true, role: true, username: true } })).toEqual([{ id: userId, role: 'ADMIN', username: 'owner' }]);
      expect(await db.product.count() + await db.party.count() + await db.invoice.count()).toBe(0);
      await login(db, { identifier: 'owner', password: 'Good-pass-123', ip: null }); expect(await reconcile(db, (await db.business.findFirstOrThrow()).id)).toEqual([]);
      expect((await runSmokeTest(db, 5)).checks.filter((c) => !c.ok)).toEqual([]);
      // the site's user cannot remove history, even with the database password in hand
      for (const sql of ['ALTER TABLE "AuditLog" DISABLE TRIGGER USER', 'TRUNCATE "AuditLog" CASCADE', 'DROP TABLE "AuditLog" CASCADE', 'DELETE FROM "AuditLog"', 'DROP POLICY yc_app ON "AuditLog"', "SET session_replication_role = 'replica'", 'CREATE TABLE public.x (i int)', 'DELETE FROM _prisma_migrations'])
        await expect(db.$executeRawUnsafe(sql), sql).rejects.toThrow();
      expect(await db.auditLog.count()).toBeGreaterThan(0);
    } finally { await db.$disconnect(); }
    const up = run(ownerUrl(), '--update'); expect(up.out).toContain('up to date'); expect(up.out).not.toContain('DATABASE_URL='); expect(up.code).toBe(0);
    // the backup user (ops/backup) reads everything and changes nothing
    const b = run(ownerUrl(), '--backup-user'); expect(b.code).toBe(0); expect(b.out).not.toContain('DATABASE_URL=');
    const saver = new pg.Client({ connectionString: /BACKUP_URL=(\S+)/.exec(b.out)![1]! }); await saver.connect();
    try {
      for (const t of ['Business', 'User', 'AuditLog']) expect(Number((await saver.query(`SELECT count(*) FROM "${t}"`)).rows[0].count), t).toBeGreaterThan(0);
      for (const sql of ['DELETE FROM "User"', `UPDATE "Business" SET name = 'x'`, 'CREATE TABLE public.x (id int)']) await expect(saver.query(sql), sql).rejects.toThrow('permission denied');
    } finally { await saver.end(); }
    const again = run(ownerUrl()); expect(again.code).toBe(1); expect(again.out).toMatch(/already has data in: .*Business.*Nothing was changed/);
  }, 180_000); // runs the real command five times
});
