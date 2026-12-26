// Products, categories, import and export on the real database.
import { randomUUID as uuid } from 'node:crypto';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { can } from '@/server/auth/permissions';
import type { Actor } from '@/server/services/core';
import { reconcile } from '@/server/services/catalog';
import { toXlsx } from '@/lib/xlsx';
import { readXlsx } from '../xlsx';
import { createProduct, createVariants, exportProducts, importProducts, issueBarcode, listCategories, listProducts, listStock, productByBarcode, saveCategory, stockSummary, updateProduct } from '@/server/services/products';
import { EMPTY, isRetailBarcode, type Filter, type RawProduct } from '@/app/(app)/products/_lib/rules';
import { getProductImage, saveProductImage } from '@/server/services/product-image';
import { makeBusiness, makeUser, testDb, wipe } from '../helpers';

const db = testDb(); let b = '', admin: Actor, staff: Actor;
const ALL: Filter = { text: '', category: '', show: 'active' };
const raw = (o: Partial<RawProduct> = {}): RawProduct => ({ ...EMPTY, name: 'Kurta', price: '500', ...o });
const add = (o: Partial<RawProduct> = {}, id = uuid(), active = true) => createProduct(db, admin, { id, raw: raw(o), active });
const names = async (f: Partial<Filter>) => (await listProducts(db, admin, { ...ALL, ...f }, 1, 50)).rows.map((p) => p.name);

beforeEach(async () => {
  await wipe(db); b = (await makeBusiness(db)).id;
  admin = { id: (await makeUser(db, b, 'boss', 'right-pass-1', 'ADMIN')).id, businessId: b, role: 'ADMIN' };
  staff = { id: (await makeUser(db, b, 'till', 'right-pass-1')).id, businessId: b, role: 'STAFF' };
});
afterAll(() => db.$disconnect());

describe('adding a product', () => {
  it('opening stock: movement, average cost and journal at the purchase price', async () => {
    const p = await add({ purchase: '80.50', stock: '10', category: 'Men', gst: '18', mrp: '600', low: '2.5' });
    expect(p).toMatchObject({ category: 'Men', gst: 1800, price: 50_000, mrp: 60_000, stock: 10_000, low: 2_500, hasHistory: true, cost: { purchase: 8050, avg4: 805_000 } });
    expect(await db.stockMovement.findMany()).toMatchObject([{ type: 'OPENING', sourceKey: `OPEN:${p.id}` }]);
    const j = await db.journal.findFirstOrThrow({ include: { entries: { include: { account: true } } } });
    expect([j.source, j.sourceId]).toEqual(['OPENING_STOCK', p.id]);
    expect(j.entries.map((e) => [e.account.code, Number(e.debit) - Number(e.credit)]).sort()).toEqual([['INVENTORY', 805], ['OPENING_EQUITY', -805]]);
    expect((await db.auditLog.findMany()).map((a) => a.action)).toEqual(['category.create', 'product.create']);
    expect(await reconcile(db, b)).toEqual([]);
  });
  it('the same form sent twice, also in parallel, adds one product', async () => {
    const id = uuid(), [x, y] = await Promise.all([add({ stock: '5', purchase: '10' }, id), add({ stock: '5', purchase: '10' }, id)]);
    expect(x).toEqual(y); expect(await db.product.count()).toBe(1); expect(x.stock).toBe(5000);
  });
  it('refuses a used SKU or barcode in any form, and saves nothing', async () => {
    await add({ name: 'First', sku: 'K-1', barcode: '036000291452' });
    await expect(add({ sku: 'k-1' })).rejects.toMatchObject({ code: 'VALIDATION', fieldErrors: { sku: 'First already uses this SKU' } });
    await expect(add({ barcode: '0036000291452' })).rejects.toMatchObject({ fieldErrors: { barcode: 'First already uses this barcode' } });
    await expect(add({ category: 'New one', price: '-1' })).rejects.toMatchObject({ fieldErrors: { price: expect.any(String) } });
    expect([await db.product.count(), await db.category.count()]).toEqual([1, 0]);
    const race = await Promise.allSettled([add({ sku: 'R' }), add({ sku: 'r' })]);
    expect(race.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
  });
  it('"_" in a category name matches only itself', async () => { await add({ category: 'TXshirt' }); await add({ name: 'B', category: 'T_shirt' }); expect((await listCategories(db, b)).length).toBe(2); });
});

describe('sizes and colours (D-054)', () => {
  const v = (size: string, colour: string, stock = '') => ({ id: uuid(), size, colour, stock });
  it('adds one product each, with its own stock, barcode and name, and one shared picture; sent twice adds nothing', async () => {
    const variants = [v('m', 'black', '5'), v('L', 'Black', '2'), v('M', 'navy  BLUE')], input = { raw: raw({ name: 'Shirt', purchase: '100', category: 'Men' }), active: true, variants };
    const made = await createVariants(db, admin, input);
    expect(made.map((p) => [p.name, p.size, p.colour, p.stock])).toEqual([['Shirt, Black, M', 'M', 'Black', 5000], ['Shirt, Black, L', 'L', 'Black', 2000], ['Shirt, Navy blue, M', 'M', 'Navy blue', 0]]);
    expect(new Set(made.map((p) => p.barcode)).size).toBe(3); expect(made.every((p) => isRetailBarcode(p.barcode))).toBe(true);
    await createVariants(db, admin, input); expect(await db.product.count()).toBe(3); expect(await reconcile(db, b)).toEqual([]);
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
    await saveProductImage(db, admin, made[0]!.id, png);
    const now = (await listProducts(db, admin, ALL, 1, 50)).rows; expect(now.every((p) => p.image !== null)).toBe(true); expect(await db.productImage.count()).toBe(1);
    expect((await getProductImage(db, b, made[1]!.id))?.mime).toBe('image/png'); expect(await getProductImage(db, uuid(), made[1]!.id)).toBeNull();
    await saveProductImage(db, admin, made[1]!.id, null); expect(await getProductImage(db, b, made[1]!.id)).toBeNull(); expect(await getProductImage(db, b, made[2]!.id)).not.toBeNull();
  });
  it('all or none: a mistake in one saves nothing, and the same one twice is refused', async () => {
    await expect(createVariants(db, admin, { raw: raw({ purchase: '10' }), active: true, variants: [v('M', '', '5'), v('L', '', 'x')] })).rejects.toMatchObject({ fieldErrors: { stock: expect.any(String) } });
    await expect(createVariants(db, admin, { raw: raw(), active: true, variants: [v('M', ''), v(' m', '')] })).rejects.toMatchObject({ code: 'VALIDATION' });
    expect(await db.product.count()).toBe(0);
  });
  it('an old product gets a size later, and the name follows a change', async () => {
    const p = await add({ name: 'Jeans' });
    expect((await updateProduct(db, admin, { id: p.id, raw: raw({ name: 'Jeans', size: '32' }), active: true }))).toMatchObject({ name: 'Jeans, 32', size: '32' });
    expect((await updateProduct(db, admin, { id: p.id, raw: raw({ name: 'Jeans' }), active: true }))).toMatchObject({ name: 'Jeans', size: '' });
  });
});

describe('changing a product', () => {
  it('writes price changes and other changes to the history separately, and nothing when nothing changed', async () => {
    const p = await add({ purchase: '80', category: 'Men' }); await db.$executeRaw`TRUNCATE "AuditLog"`;
    await updateProduct(db, admin, { id: p.id, raw: raw({ purchase: '80', category: 'men' }), active: true });
    expect(await db.auditLog.count()).toBe(0);
    await updateProduct(db, admin, { id: p.id, raw: raw({ purchase: '80', category: 'Men', price: '550', hsn: '6205' }), active: false });
    const log = await db.auditLog.findMany({ orderBy: { id: 'asc' } });
    expect(log.map((a) => [a.action, a.before, a.after])).toEqual([
      ['product.price_change', { name: 'Kurta', salePrice: '500.00' }, { name: 'Kurta', salePrice: '550.00' }],
      ['product.update', { name: 'Kurta', hsn: null, active: true }, { name: 'Kurta', hsn: '6205', active: false }],
    ]);
  });
  it('never changes stock, and locks the unit once stock has moved (P8)', async () => {
    const still = await add({ name: 'No stock' }), moved = await add({ stock: '3', purchase: '10' });
    expect((await updateProduct(db, admin, { id: still.id, raw: raw({ name: 'No stock', unit: 'BOX' }), active: true })).unit).toBe('BOX');
    await expect(updateProduct(db, admin, { id: moved.id, raw: raw({ unit: 'KG' }), active: true })).rejects.toMatchObject({ fieldErrors: { unit: expect.any(String) } });
    expect((await updateProduct(db, admin, { id: moved.id, raw: raw({ stock: '99' }), active: true })).stock).toBe(3000);
    expect(await reconcile(db, b)).toEqual([]);
  });
  it('a product of another shop is never found', async () => {
    const p = await add(), o = await makeBusiness(db), other = { ...admin, businessId: o.id };
    await expect(updateProduct(db, other, { id: p.id, raw: raw(), active: true })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect((await listProducts(db, other, ALL, 1, 50)).total).toBe(0); expect((await stockSummary(db, other)).active).toBe(0);
    await expect(saveCategory(db, other, { id: uuid(), name: 'X' })).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});

describe('finding products', () => {
  beforeEach(async () => {
    await add({ name: 'Blue Shirt', sku: 'SH-1', barcode: '036000291452', category: 'Men', stock: '10', purchase: '100', low: '5' });
    await add({ name: 'Red Saree', category: 'Women', stock: '2', purchase: '700', low: '2' });
    await add({ name: 'Cap', category: 'Kids' }); await add({ name: 'Old Cap' }, uuid(), false);
  });
  it('searches and filters on the server', async () => {
    expect(await names({})).toEqual(['Blue Shirt', 'Cap', 'Red Saree']); expect(await names({ text: 'shirt BLUE' })).toEqual(['Blue Shirt']);
    expect(await names({ text: 'sh-1' })).toEqual(['Blue Shirt']); expect(await names({ text: '0036000291452' })).toEqual(['Blue Shirt']);
    expect(await names({ show: 'low' })).toEqual(['Red Saree']); expect(await names({ show: 'out' })).toEqual(['Cap']);
    expect(await names({ show: 'nocost' })).toEqual(['Cap']); expect(await names({ show: 'inactive' })).toEqual(['Old Cap']);
    const men = (await listCategories(db, b)).find((c) => c.name === 'Men')!; expect(men.count).toBe(1); expect(await names({ category: men.id })).toEqual(['Blue Shirt']);
    expect((await listStock(db, admin, ALL, 1, 50)).rows.map((p) => p.name)).toEqual(['Cap', 'Red Saree', 'Blue Shirt']);
    expect(await listProducts(db, admin, ALL, 9, 2)).toMatchObject({ total: 3, page: 2, rows: [{ name: 'Red Saree' }] });
    expect(await productByBarcode(db, admin, '0036000291452')).toMatchObject({ name: 'Blue Shirt' }); expect(await productByBarcode(db, admin, '96385074')).toBeNull();
  });
  it('T27: staff get no cost and no stock value', async () => {
    expect(await stockSummary(db, admin)).toEqual({ active: 3, low: 1, out: 1, cost: { value: 240_000, missing: 0 } });
    expect(await stockSummary(db, staff)).toEqual({ active: 3, low: 1, out: 1 });
    const seen = JSON.stringify([await listProducts(db, staff, ALL, 1, 50), await listStock(db, staff, ALL, 1, 50), await productByBarcode(db, staff, '036000291452')]);
    expect(seen).not.toMatch(/cost|purchase|avg/i); expect(can(staff, 'product.manage')).toBe(false);
  });
});

it('categories: no duplicates in any letter case; renaming reaches the products', async () => {
  const p = await add({ category: 'Men' }), c = (await listCategories(db, b))[0]!;
  await expect(saveCategory(db, admin, { name: 'MEN' })).rejects.toThrow('already');
  await saveCategory(db, admin, { id: c.id, name: 'Gents' }); expect((await listProducts(db, admin, ALL, 1, 5)).rows[0]).toMatchObject({ id: p.id, category: 'Gents' });
});
it('issues the next free in-store barcode', async () => {
  const one = await issueBarcode(db, b); await add({ barcode: one }); const two = await issueBarcode(db, b);
  expect(one).toMatch(/^2\d{12}$/); expect(isRetailBarcode(two) && two !== one).toBe(true);
});

describe('CSV', () => {
  const csv = 'Name,Selling price,GST %,Category,Purchase price,Opening stock,SKU\nShirt,500,5,Men,200,10,S1\nBad,,5,,,,\nCap,99.50,5,men,,,\n';
  it('checks first; saves the good rows only when the person saw exactly the bad ones', async () => {
    expect(await importProducts(db, admin, csv, null)).toMatchObject({ saved: false, ready: 2, errors: [{ row: 3 }] });
    expect(await importProducts(db, admin, csv, [])).toMatchObject({ saved: false }); expect(await db.product.count()).toBe(0);
    expect(await importProducts(db, admin, csv, [3])).toMatchObject({ saved: true, ready: 2 });
    expect([await db.product.count(), await db.category.count(), await db.auditLog.count({ where: { action: 'product.create' } })]).toEqual([2, 1, 2]);
    expect(await reconcile(db, b)).toEqual([]);
    expect(await importProducts(db, admin, csv, [3])).toMatchObject({ saved: false, ready: 0 }); // the same file again
    expect(await db.product.count()).toBe(2);
  });
  it('a full file of rows with stock fits in one transaction', async () => {
    const big = 'Name,Selling price,GST %,Purchase price,Opening stock,SKU\n' + Array.from({ length: 2000 }, (_, i) => `P${i},10,5,3.33,7,S${i}`).join('\n');
    expect(await importProducts(db, admin, big, [])).toMatchObject({ saved: true, ready: 2000 }); expect(await reconcile(db, b)).toEqual([]);
  });
  it('exports what the filter shows', async () => {
    await add({ name: 'A', category: 'Men', purchase: '5', gst: '18' }); await add({ name: 'B' });
    const r = await exportProducts(db, admin, { ...ALL, text: 'A' }); expect(r.count).toBe(1); expect(readXlsx(toXlsx(r.sheet)).at(-1)!.slice(0, 11)).toEqual(['A', '', '', 'Men', 'PCS', '', '', '', '18%', '5.00', '500.00']);
  });
});
