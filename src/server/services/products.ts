// Products, categories, in-store barcodes, CSV import and export (PRD-01..06, BAR-03). Stock itself changes only through stock.ts.
import type { Prisma } from '@/generated/prisma/client';
import type { Db, Tx } from '@/server/db';
import { AppError } from '@/server/errors';
import { can, type PermissionSubject } from '@/server/auth/permissions';
import { cost4Of, dbMoney, dbQty, dbRate, milliOf, paiseOf, rateOf } from '@/lib/money';
import type { Sheet } from '@/lib/xlsx';
import { checkImport, productSheet, type ImportResult } from '@/app/(app)/products/_lib/csv';
import { barcodeKey, checkProduct, colourText, nextInStoreBarcode, sizeText, type Filter, type ProductValues, type ProductView, type RawProduct, type ShopSettings } from '@/app/(app)/products/_lib/rules';
import { audit, inTx, type Actor } from './core';
import { postJournal } from './ledger';
import { imageVersion, WITH_IMAGE } from './product-image';
import { lockProducts, openStock, settleCost, stockDiffPostings } from './stock';

type Reader = PermissionSubject & { businessId: string };
const INCLUDE = { category: { select: { name: true } }, movements: { take: 1, select: { id: true } }, ...WITH_IMAGE } satisfies Prisma.ProductInclude;
type Row = Prisma.ProductGetPayload<{ include: typeof INCLUDE }>;

/** Cost is added only for people who may see it (D-028, T27). */
const view = (p: Row, withCost: boolean): ProductView => ({
  id: p.id, name: p.name, size: p.size ?? '', colour: p.colour ?? '', category: p.category?.name ?? '', unit: p.unit, barcode: p.barcode ?? '', sku: p.sku ?? '', hsn: p.hsn ?? '', gst: rateOf(p.gstRate),
  price: paiseOf(p.salePrice), mrp: p.mrp === null ? null : paiseOf(p.mrp), stock: milliOf(p.stockQty), low: milliOf(p.lowStockLevel), active: p.active, hasHistory: p.movements.length > 0, image: imageVersion(p),
  ...(withCost && { cost: { purchase: paiseOf(p.purchasePrice), avg4: cost4Of(p.avgCost) } }),
});

// ── Reading ────────────────────────────────────────────────────
function whereOf(db: Db, user: Reader, f: Filter): Prisma.ProductWhereInput {
  const level = db.product.fields.lowStockLevel;
  return {
    businessId: user.businessId, active: f.show !== 'inactive', ...(f.category && { categoryId: f.category }),
    ...(f.show === 'low' && { stockQty: { gt: 0, lte: level } }), ...(f.show === 'out' && { stockQty: { lte: 0 } }),
    ...(f.show === 'nocost' && can(user, 'cost.view') && { avgCost: 0, purchasePrice: 0 }),
    AND: f.text.split(/\s+/).filter(Boolean).slice(0, 8).map((w) => ({ OR: [
      { name: { contains: w, mode: 'insensitive' as const } }, { sku: { contains: w, mode: 'insensitive' as const } }, { barcode: { contains: w } },
      ...(/^0\d{12}$/.test(w) ? [{ barcode: w.slice(1) }] : []), // EAN-13 form of a stored UPC-A code
    ] })),
  };
}

export async function listProducts(db: Db, user: Reader, f: Filter, page: number, pageSize: number) {
  const where = whereOf(db, user, f), total = await db.product.count({ where });
  const at = Math.min(Math.max(1, page), Math.max(1, Math.ceil(total / pageSize)));
  const rows = await db.product.findMany({ where, include: INCLUDE, orderBy: [{ name: 'asc' }, { id: 'asc' }], skip: (at - 1) * pageSize, take: pageSize });
  return { rows: rows.map((p) => view(p, can(user, 'cost.view'))), total, page: at };
}

/** The stock list: most urgent first (out, low, then the rest). */
export async function listStock(db: Db, user: Reader, f: Filter, page: number, pageSize: number) {
  // shortcut: sorts ids in memory, fine for some ten thousand products; move the order into SQL beyond that.
  const all = await db.product.findMany({ where: whereOf(db, user, f), select: { id: true, name: true, stockQty: true, lowStockLevel: true } });
  const urgency = (stock: number, low: number) => (stock <= 0 ? 0 : stock <= low ? 1 : 2);
  const ids = all.map((p) => { const stock = milliOf(p.stockQty), low = milliOf(p.lowStockLevel); return { id: p.id, name: p.name, u: urgency(stock, low), spare: stock - low }; })
    .sort((a, b) => a.u - b.u || a.spare - b.spare || a.name.localeCompare(b.name) || a.id.localeCompare(b.id)).map((p) => p.id);
  const at = Math.min(Math.max(1, page), Math.max(1, Math.ceil(ids.length / pageSize)));
  return { rows: await productsById(db, user, ids.slice((at - 1) * pageSize, at * pageSize)), total: ids.length, page: at };
}

/** In the order asked for. Unknown ids are left out. */
export async function productsById(db: Db, user: Reader, ids: string[]) {
  const by = new Map((await db.product.findMany({ where: { businessId: user.businessId, id: { in: ids } }, include: INCLUDE })).map((p) => [p.id, view(p, can(user, 'cost.view'))]));
  return ids.flatMap((id) => by.get(id) ?? []);
}

/** Counts for the tiles, and (cost.view only) what the stock is worth, equal to the Stock account. */
export async function stockSummary(db: Db, user: Reader) {
  const base = { businessId: user.businessId, active: true };
  const [active, low, out, value, noCost] = await Promise.all([
    db.product.count({ where: base }), db.product.count({ where: { ...base, stockQty: { gt: 0, lte: db.product.fields.lowStockLevel } } }), db.product.count({ where: { ...base, stockQty: { lte: 0 } } }),
    can(user, 'cost.view') ? db.$queryRaw<{ v: Prisma.Decimal | null }[]>`SELECT SUM(ROUND("stockQty" * "avgCost", 2)) AS v FROM "Product" WHERE "businessId" = ${user.businessId}::uuid` : null,
    can(user, 'cost.view') ? db.product.count({ where: { businessId: user.businessId, stockQty: { gt: 0 }, avgCost: 0 } }) : 0,
  ]);
  return { active, low, out, ...(value && { cost: { value: paiseOf(value[0]?.v), missing: noCost } }) };
}

export interface CategoryView { id: string; name: string; count: number } // count = active products
export async function listCategories(db: Db, businessId: string): Promise<CategoryView[]> {
  const rows = await db.category.findMany({ where: { businessId }, include: { _count: { select: { products: { where: { active: true } } } } }, orderBy: { name: 'asc' } });
  return rows.map((c) => ({ id: c.id, name: c.name, count: c._count.products }));
}

/** A scanned code: the product with this barcode, active or not. */
export async function productByBarcode(db: Db, user: Reader, code: string): Promise<ProductView | null> {
  const key = barcodeKey(code.trim());
  const p = await db.product.findFirst({ where: { businessId: user.businessId, barcode: { in: key.length === 13 && key.startsWith('0') ? [key, key.slice(1)] : [key] } }, include: INCLUDE });
  return p && view(p, can(user, 'cost.view'));
}

// ── Writing ────────────────────────────────────────────────────
/** One product change at a time per shop, so two people cannot save the same SKU, barcode or category together. Billing does not wait for this. */
const lockCatalog = (tx: Tx, businessId: string) => tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`products:${businessId}`}, 0))`;

async function clashes(tx: Tx, businessId: string, raw: RawProduct, exceptId: string) {
  const sku = raw.sku.trim(), code = barcodeKey(raw.barcode.trim());
  const rows = await tx.product.findMany({
    where: { businessId, id: { not: exceptId }, OR: [...(sku ? [{ sku: { equals: sku, mode: 'insensitive' as const } }] : []), ...(code ? [{ barcode: { in: [code, code.replace(/^0(?=\d{12}$)/, '')] } }] : [])] },
    select: { name: true, sku: true, barcode: true },
  });
  return rows.map((p) => ({ name: p.name, sku: p.sku ?? '', barcode: p.barcode ?? '' }));
}
function check(raw: RawProduct, others: Parameters<typeof checkProduct>[1]): ProductValues {
  const { errors, values } = checkProduct(raw, others), first = Object.values(errors)[0];
  if (first) throw new AppError('VALIDATION', first, errors as Record<string, string>);
  return values;
}
/** Compared here, not in SQL: there "_" and "%" in a name would match other letters. */
const sameCategory = async (tx: Tx, businessId: string, name: string, exceptId?: string) =>
  (await tx.category.findMany({ where: { businessId } })).find((c) => c.id !== exceptId && c.name.toLowerCase() === name.toLowerCase());
async function categoryId(tx: Tx, actor: Actor, name: string): Promise<string | null> {
  if (!name) return null;
  const c = await sameCategory(tx, actor.businessId, name);
  if (c) return c.id;
  const made = await tx.category.create({ data: { businessId: actor.businessId, name } });
  await audit(tx, actor, 'category.create', 'Category', made.id, { after: { name } });
  return made.id;
}
const columns = (v: ProductValues) => ({
  name: v.name, size: v.size || null, colour: v.colour || null, unit: v.unit, barcode: v.barcode || null, sku: v.sku || null, hsn: v.hsn || null, gstRate: dbRate(v.gst),
  salePrice: dbMoney(v.price), mrp: v.mrp === null ? null : dbMoney(v.mrp), purchasePrice: dbMoney(v.purchase), lowStockLevel: dbQty(v.low),
});

/** Opening stock comes in at the purchase price (PNL-04). */
const openingEntries = (value: number) => stockDiffPostings(0, value);

/** `id` is made by the form, so sending the same form twice adds one product. */
export async function createProduct(db: Db, actor: Actor, input: { id: string; raw: RawProduct; active: boolean }): Promise<ProductView> {
  await inTx(db, async (tx) => { await lockCatalog(tx, actor.businessId); await addOne(tx, actor, input); });
  return (await productsById(db, actor, [input.id]))[0]!;
}
async function addOne(tx: Tx, actor: Actor, input: { id: string; raw: RawProduct; active: boolean; pictureFromId?: string }) {
  if (await tx.product.findFirst({ where: { id: input.id, businessId: actor.businessId }, select: { id: true } })) return;
  const v = check(input.raw, await clashes(tx, actor.businessId, input.raw, input.id)), date = new Date();
  await tx.product.create({ data: { id: input.id, businessId: actor.businessId, categoryId: await categoryId(tx, actor, v.category), active: input.active, pictureFromId: input.pictureFromId, ...columns(v) } });
  const entries = openingEntries(await openStock(tx, actor.businessId, [{ id: input.id, ...v }], date));
  await postJournal(tx, { businessId: actor.businessId, date, source: 'OPENING_STOCK', sourceId: input.id, entries });
  await audit(tx, actor, 'product.create', 'Product', input.id, { after: { ...columns(v), category: v.category, active: input.active, openingStock: dbQty(v.stock) } });
}

export interface Variant { id: string; size: string; colour: string; stock: string }
/** One product for each size and colour, all or none, each with its own new barcode (D-054). They show the picture of the first one. */
export async function createVariants(db: Db, actor: Actor, input: { raw: RawProduct; active: boolean; variants: Variant[] }): Promise<ProductView[]> {
  const { raw, active, variants } = input, names = variants.map((v) => `${colourText(v.colour)}|${sizeText(v.size)}`);
  if (new Set(names).size !== names.length) throw new AppError('VALIDATION', 'The same size and colour is there twice.');
  await inTx(db, async (tx) => {
    await lockCatalog(tx, actor.businessId);
    const used = await inStoreCodes(tx, actor.businessId);
    for (const { id, ...own } of variants) {
      const barcode = nextInStoreBarcode(used); used.push(barcode);
      await addOne(tx, actor, { id, active, raw: { ...raw, ...own, sku: '', barcode }, pictureFromId: id === variants[0]!.id ? undefined : variants[0]!.id });
    }
  });
  return productsById(db, actor, variants.map((v) => v.id));
}

const PRICES = ['salePrice', 'mrp', 'purchasePrice'];
/** The stock quantity is never changed here; stock without a cost is valued at the purchase price. Price changes get their own audit row (AC-17). */
export async function updateProduct(db: Db, actor: Actor, input: { id: string; raw: RawProduct; active: boolean }): Promise<ProductView> {
  await inTx(db, async (tx) => {
    await lockCatalog(tx, actor.businessId);
    const locked = (await lockProducts(tx, actor.businessId, [input.id])).get(input.id)!; // a sale running now finishes first, so the unit check below is certain
    const old = await tx.product.findFirstOrThrow({ where: { id: input.id }, include: INCLUDE });
    const v = check({ ...input.raw, stock: '' }, await clashes(tx, actor.businessId, input.raw, input.id));
    if (v.unit !== old.unit && old.movements.length) throw new AppError('VALIDATION', 'The unit is fixed, because this product has stock history.', { unit: 'Fixed, because this product has stock history' });
    const was = view(old, true), before: Record<string, string | boolean | null> = { ...columns({ ...was, purchase: was.cost!.purchase }), category: was.category, active: was.active };
    const catId = await categoryId(tx, actor, v.category), cat = catId === old.categoryId ? was.category : v.category; // "men" typed for "Men" is no change
    const after: Record<string, string | boolean | null> = { ...columns(v), category: cat, active: input.active };
    const changed = Object.keys(after).filter((k) => after[k] !== before[k]);
    await settleCost(tx, actor, locked, v.purchase * 100);
    if (!changed.length) return;
    await tx.product.update({ where: { id: old.id }, data: { ...columns(v), categoryId: catId, active: input.active } });
    for (const [action, keys] of [['product.price_change', changed.filter((k) => PRICES.includes(k))], ['product.update', changed.filter((k) => !PRICES.includes(k))]] as const) {
      const pick = (o: typeof after) => ({ name: v.name, ...Object.fromEntries(keys.map((k) => [k, o[k] ?? null])) });
      if (keys.length) await audit(tx, actor, action, 'Product', old.id, { before: { ...pick(before), name: old.name }, after: pick(after) });
    }
  });
  return (await productsById(db, actor, [input.id]))[0]!;
}

/** Adds a category, or renames one when `id` is given (PRD-04). */
export async function saveCategory(db: Db, actor: Actor, input: { id?: string; name: string }): Promise<{ id: string }> {
  return inTx(db, async (tx) => {
    await lockCatalog(tx, actor.businessId);
    const same = await sameCategory(tx, actor.businessId, input.name, input.id);
    if (same) throw new AppError('VALIDATION', `There is already a category “${same.name}”.`, { name: `There is already a category “${same.name}”` });
    if (!input.id) return { id: (await categoryId(tx, actor, input.name))! };
    const old = await tx.category.findFirst({ where: { id: input.id, businessId: actor.businessId } });
    if (!old) throw new AppError('NOT_FOUND', 'This category was not found. Reload and try again.');
    await tx.category.update({ where: { id: old.id }, data: { name: input.name } });
    await audit(tx, actor, 'category.rename', 'Category', old.id, { before: { name: old.name }, after: { name: input.name } });
    return { id: old.id };
  });
}

/** Next free in-store EAN-13 (BAR-03). It belongs to the product once that is saved; a clash is refused then. */
export const issueBarcode = async (db: Db, businessId: string): Promise<string> => nextInStoreBarcode(await inStoreCodes(db, businessId));
async function inStoreCodes(db: Db | Tx, businessId: string) {
  const used = await db.product.findMany({ where: { businessId, barcode: { startsWith: '2' } }, select: { barcode: true } });
  return used.map((p) => p.barcode!).filter((c) => c.length === 13);
}

// ── CSV ────────────────────────────────────────────────────────
export type ImportReport = Pick<ImportResult, 'problem' | 'ignored' | 'errors'> & { ready: number; saved: boolean };
/** Checks every row on the server. Saves only when `leaveOut` names exactly the rows with mistakes (the person has seen them), and then all
 *  the other rows or none. Otherwise nothing is saved and the report comes back. */
export async function importProducts(db: Db, actor: Actor, text: string, leaveOut: number[] | null): Promise<ImportReport> {
  return inTx(db, async (tx) => {
    await lockCatalog(tx, actor.businessId);
    const existing = await tx.product.findMany({ where: { businessId: actor.businessId }, select: { name: true, sku: true, barcode: true } });
    const { ready, ...rest } = checkImport(text, existing.map((p) => ({ name: p.name, sku: p.sku ?? '', barcode: p.barcode ?? '' })));
    const report = { ...rest, ready: ready.length };
    if (!leaveOut || rest.problem || !ready.length || rest.errors.length !== leaveOut.length || rest.errors.some((e) => !leaveOut.includes(e.row))) return { ...report, saved: false };

    const categories = new Map<string, string | null>();
    for (const { category: c } of ready) if (!categories.has(c.toLowerCase())) categories.set(c.toLowerCase(), await categoryId(tx, actor, c));
    const rows = ready.map((v) => ({ ...v, id: crypto.randomUUID() })), date = new Date(), importId = crypto.randomUUID(), { businessId, id: userId } = actor;
    await tx.product.createMany({ data: rows.map((v) => ({ id: v.id, businessId, categoryId: categories.get(v.category.toLowerCase()) ?? null, active: v.active, ...columns(v) })) });
    // One journal for the whole file: the products are in its audit rows and stock movements.
    await postJournal(tx, { businessId, date, source: 'OPENING_STOCK', sourceId: importId, memo: `Import of ${rows.length} products`, entries: openingEntries(await openStock(tx, businessId, rows, date)) });
    await tx.auditLog.createMany({ data: rows.map((v) => ({ businessId, userId, action: 'product.create', entityType: 'Product', entityId: v.id, after: { ...columns(v), category: v.category, active: v.active, openingStock: dbQty(v.stock), importId } })) });
    return { ...report, saved: true };
  });
}

/** Everything that matches the filter, for Excel. Admin only: it has purchase prices. */
export async function exportProducts(db: Db, user: Reader, f: Filter): Promise<{ sheet: Sheet; count: number }> {
  const rows = await db.product.findMany({ where: whereOf(db, user, f), include: INCLUDE, orderBy: { name: 'asc' } });
  return { sheet: productSheet(rows.map((p) => view(p, can(user, 'cost.view'))), (await shopSettings(db, user.businessId)).name), count: rows.length };
}

export async function shopSettings(db: Db, businessId: string): Promise<ShopSettings & { labelLayout: string }> {
  const b = await db.business.findUniqueOrThrow({ where: { id: businessId }, select: { name: true, gstRegistered: true, pricesIncludeTax: true, labelLayout: true } });
  return { name: b.name, gstRegistered: b.gstRegistered, pricesIncludeGst: b.pricesIncludeTax, labelLayout: b.labelLayout };
}
