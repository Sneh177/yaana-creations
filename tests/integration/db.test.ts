// Database guarantees the billing phases depend on: transactions, row locking, unique numbering, table lock-down.
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { nextDocNumber } from '@/server/services/numbering';
import { dbStatus, runSmokeTest } from '@/server/services/system';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@/generated/prisma/client';
import { makeBusiness, testDb, wipe } from '../helpers';

const db = testDb();
afterAll(() => db.$disconnect());
let businessId: string;
beforeEach(async () => { await wipe(db); businessId = (await makeBusiness(db)).id; });

describe('hosting smoke test (same code runs on Amplify via /api/admin/smoke-test)', () => {
  it('passes: reachable, rollback, FOR UPDATE locking, RLS on every table', async () => {
    const r = await runSmokeTest(db, 20);
    expect(r.checks.map((c) => `${c.name}: ${c.ok}`)).toEqual([
      'Database reachable: true', 'Rollback on error: true', 'SELECT … FOR UPDATE locking: true', 'Tables locked (RLS on): true',
    ]);
  });
});

describe('Admin database status (H4)', () => {
  it('reports up on the test database and "down" (without throwing) when the database is unreachable', async () => {
    expect((await dbStatus(db)).up).toBe(true);
    const dead = new PrismaClient({ adapter: new PrismaPg({ connectionString: 'postgresql://nobody:x@127.0.0.1:1/none', connectionTimeoutMillis: 2000 }) });
    try { expect(await dbStatus(dead)).toEqual({ up: false }); } finally { await dead.$disconnect(); }
  });

  it('two self-tests at once do not collide on the scratch table (L10)', async () => {
    const [a, b] = await Promise.all([runSmokeTest(db, 4), runSmokeTest(db, 4)]);
    expect([a.ok, b.ok]).toEqual([true, true]);
  });
});

describe('invoice numbering', () => {
  it('20 bills saved at the same moment get 20 different, gap-free numbers', async () => {
    const date = new Date('2026-12-25T10:00:00+05:30');
    const nums = await Promise.all(Array.from({ length: 20 }, () => db.$transaction((tx) => nextDocNumber(tx, businessId, 'INVOICE', date))));
    const seqs = nums.map((n) => n.seq).sort((a, b) => a - b);
    expect(seqs).toEqual(Array.from({ length: 20 }, (_, i) => i + 1));
    expect(nums.find((n) => n.seq === 1)?.number).toBe('INV/26-27/0001');
  });

  it('a failed bill gives its number back (rollback), so there are no gaps', async () => {
    await expect(db.$transaction(async (tx) => {
      await nextDocNumber(tx, businessId, 'INVOICE');
      throw new Error('payment failed');
    })).rejects.toThrow('payment failed');
    const n = await db.$transaction((tx) => nextDocNumber(tx, businessId, 'INVOICE'));
    expect(n.seq).toBe(1);
  });

  it('numbering restarts each financial year and series are separate', async () => {
    const a = await db.$transaction((tx) => nextDocNumber(tx, businessId, 'INVOICE', new Date('2027-03-31T12:00:00+05:30')));
    const b = await db.$transaction((tx) => nextDocNumber(tx, businessId, 'INVOICE', new Date('2027-04-01T12:00:00+05:30')));
    const c = await db.$transaction((tx) => nextDocNumber(tx, businessId, 'CREDIT_NOTE', new Date('2027-04-01T12:00:00+05:30')));
    expect([a.number, b.number, c.number]).toEqual(['INV/26-27/0001', 'INV/27-28/0001', 'CN/27-28/0001']);
  });

  it("the shop's own prefix goes on into the next financial year, with the year inside it", async () => {
    await db.numberSeries.createMany({ data: [{ businessId, type: 'INVOICE', fyCode: '2627', prefix: 'YC/' }, { businessId, type: 'CREDIT_NOTE', fyCode: '2627', prefix: 'R26-27/' }] });
    const next = (type: 'INVOICE' | 'CREDIT_NOTE') => db.$transaction((tx) => nextDocNumber(tx, businessId, type, new Date('2027-04-01T12:00:00+05:30')));
    expect([(await next('INVOICE')).number, (await next('CREDIT_NOTE')).number, (await next('INVOICE')).number]).toEqual(['YC/0001', 'R27-28/0001', 'YC/0002']);
  });

  it('the database itself refuses a duplicate invoice number and a duplicate retry (idempotency key)', async () => {
    const user = await db.user.create({ data: { businessId, username: 'u1', name: 'u1', passwordHash: 'x' } });
    // numbered invoices are FINAL (a HELD bill has no number: H7 CHECK rule)
    const base = { businessId, status: 'FINAL' as const, isGst: false, date: new Date(), pricesIncludeTax: true, createdById: user.id, fyCode: '2627' };
    await db.invoice.create({ data: { ...base, seq: 1, number: 'INV/26-27/0001', clientRequestId: crypto.randomUUID() } });
    await expect(db.invoice.create({ data: { ...base, seq: 1, number: 'INV/26-27/0001', clientRequestId: crypto.randomUUID() } }))
      .rejects.toThrow(/Unique constraint/);
    const key = crypto.randomUUID();
    await db.invoice.create({ data: { ...base, seq: 2, number: 'INV/26-27/0002', clientRequestId: key } });
    await expect(db.invoice.create({ data: { ...base, seq: 3, number: 'INV/26-27/0003', clientRequestId: key } })).rejects.toThrow(/Unique constraint/);
  });
});
