// H5: the restore check must catch a changed value, an added row and a schema change — not only a different row count.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
// @ts-expect-error plain ESM script without types
import { adminQuery, compareDatabases, runPg, schemaDump, withDb } from '../../scripts/restore-compare.mjs';
import { makeBusiness, testDb, wipe } from '../helpers';

const db = testDb();
const live = process.env.TEST_DATABASE_URL!;
const scratchName = `yaana_restore_selftest_${Date.now()}`;
const restored = withDb(live, scratchName);
const dir = mkdtempSync(join(tmpdir(), 'yc-restore-'));
const file = join(dir, 'drill.dump');
const uuid = () => crypto.randomUUID();

async function onRestored(sql: string) {
  const c = new pg.Client({ connectionString: restored });
  await c.connect();
  try { await c.query(sql); } finally { await c.end(); }
}
/** Fresh copy of the live test database in the scratch database. */
async function restoreFresh() {
  await adminQuery(live, `DROP DATABASE IF EXISTS "${scratchName}"`);
  await adminQuery(live, `CREATE DATABASE "${scratchName}"`);
  runPg('pg_restore', ['--no-owner', '--no-privileges', '--exit-on-error', file], restored);
}

beforeAll(async () => {
  await wipe(db);
  // drill data: paise, 3-decimal quantities, Gujarati and ₹ text, a logo, a return, a cancelled bill, nulls, JSON
  const b = await makeBusiness(db);
  await db.business.update({ where: { id: b.id }, data: { name: 'યાના સ્ટોર્સ ₹', logo: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 255]), logoMime: 'image/png', address: null } });
  const u = await db.user.create({ data: { businessId: b.id, username: 'drill', name: 'ડ્રિલ', passwordHash: 'x', role: 'ADMIN' } });
  const p = await db.product.create({ data: { businessId: b.id, name: 'ચોખા (Rice) 1 kg', salePrice: '64.35', unit: 'KG', stockQty: '12.125', avgCost: '51.2375' } });
  const inv = await db.invoice.create({ data: { businessId: b.id, isGst: false, date: new Date('2026-12-25T10:00:00Z'), pricesIncludeTax: true, createdById: u.id, clientRequestId: uuid() } });
  await db.invoiceLine.create({ data: { invoiceId: inv.id, lineNo: 1, productId: p.id, name: p.name, unit: 'KG', qty: '1.250', unitPrice: '64.35', taxableValue: '80.44', gstRate: 0, lineTotal: '80.44' } });
  await db.invoice.update({ where: { id: inv.id }, data: { status: 'FINAL', fyCode: '2627', seq: 1, number: 'INV/26-27/0001', grandTotal: '80.00', roundOff: '-0.44' } });
  const il = await db.invoiceLine.findFirstOrThrow();
  await db.$transaction(async (tx) => {
    const r = await tx.salesReturn.create({ data: { businessId: b.id, invoiceId: inv.id, fyCode: '2627', seq: 1, number: 'CN/26-27/0001', date: new Date(), reason: 'ખરાબ', taxableTotal: '32.18', cgstTotal: 0, sgstTotal: 0, igstTotal: 0, total: '32.18', costTotal: '25.62', clientRequestId: uuid(), createdById: u.id } });
    await tx.salesReturnLine.create({ data: { salesReturnId: r.id, invoiceLineId: il.id, qty: '0.500', taxableValue: '32.18', cgst: 0, sgst: 0, igst: 0, lineTotal: '32.18', unitCost: '51.2375', costTotal: '25.62' } });
  });
  const inv2 = await db.invoice.create({ data: { businessId: b.id, isGst: false, date: new Date(), pricesIncludeTax: true, createdById: u.id, clientRequestId: uuid(), status: 'FINAL', fyCode: '2627', seq: 2, number: 'INV/26-27/0002' } });
  await db.invoice.update({ where: { id: inv2.id }, data: { status: 'CANCELLED', cancelledAt: new Date(), cancelledById: u.id, cancelReason: 'ભૂલ' } });
  await db.auditLog.create({ data: { businessId: b.id, userId: u.id, action: 'drill', entityType: 'Invoice', entityId: inv.id, after: { total: '80.00', note: 'ગુજરાતી ₹', nested: { a: [1, null] } } } });
  runPg('pg_dump', ['--format=custom', '--no-owner', '--no-privileges', `--file=${file}`], live);
}, 60_000);

afterAll(async () => {
  await adminQuery(live, `DROP DATABASE IF EXISTS "${scratchName}"`);
  rmSync(dir, { recursive: true, force: true });
  await db.$disconnect();
});

describe('restore check (H5)', () => {
  it('an identical restore passes', async () => {
    await restoreFresh();
    const r = await compareDatabases(live, restored);
    expect(r.diffs).toEqual([]);
    expect(r.fingerprints.Invoice).toMatch(/^2 rows, [0-9a-f]{32}$/);
  }, 60_000);

  it('one value changed by one paisa fails (the Phase 5 count-only check passed this)', async () => {
    await restoreFresh();
    await onRestored(`UPDATE "Product" SET "salePrice" = "salePrice" + 0.01`);
    expect((await compareDatabases(live, restored)).diffs.join('\n')).toMatch(/^Product: /m);
    // a protected table changed behind the triggers' back is caught too
    await onRestored(`ALTER TABLE "Invoice" DISABLE TRIGGER USER; UPDATE "Invoice" SET "grandTotal" = "grandTotal" + 1 WHERE seq = 1; ALTER TABLE "Invoice" ENABLE TRIGGER USER`);
    expect((await compareDatabases(live, restored)).diffs.join('\n')).toMatch(/^Invoice: /m);
  }, 60_000);

  it('one added row fails', async () => {
    await restoreFresh();
    await onRestored(`INSERT INTO "Category" (id, "businessId", name) SELECT gen_random_uuid(), id, 'extra' FROM "Business" LIMIT 1`);
    expect((await compareDatabases(live, restored)).diffs.join('\n')).toMatch(/^Category: /m);
  }, 60_000);

  it('a schema change fails', async () => {
    await restoreFresh();
    await onRestored(`ALTER TABLE "Category" ADD COLUMN sneaky int`);
    expect((await compareDatabases(live, restored)).diffs).toContain('schema differs (tables, columns, constraints, triggers or indexes)');
  }, 60_000);

  it('two schema dumps of the same database are equal (PostgreSQL 18 random \\restrict keys removed)', () => {
    expect(schemaDump(live)).toBe(schemaDump(live));
    expect(runPg('pg_dump', ['--schema-only'], live)).toMatch(/\\restrict /); // the raw dumps do carry the random key
  }, 60_000);
});
