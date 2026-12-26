// Shop settings (SET-01..06), Admin only. Every change is audited with before and after, never the logo bytes.
import { z } from 'zod';
import type { Prisma } from '@/generated/prisma/client';
import type { Db, Tx } from '@/server/db';
import { AppError } from '@/server/errors';
import { can } from '@/server/auth/permissions';
import { dbMoney } from '@/lib/money';
import { STATES } from '@/lib/gst';
import { formatDocNumber, fyCode } from '@/lib/numbering';
import { startPrefix } from './numbering';
import { audit, inTx, isUniqueViolation, zText, type Actor } from './core';
import { ensureAccounts, moneyAccounts, postJournal } from './ledger';
import { zGstin, zPhone, zSignedMoney } from './parties';

export const LOGO_MAX = 1024 * 1024;
const orNull = (s: string) => s || null;

export const shopSchema = z.object({
  name: zText(120).min(1, 'Enter the shop name'), address: zText(500), stateCode: z.string().refine((s) => Object.hasOwn(STATES, s), 'Choose a state'),
  phone: zPhone, email: z.union([z.literal(''), z.email('Enter a valid email')]), gstRegistered: z.boolean(), gstin: zGstin,
}).refine((v) => !v.gstRegistered || v.gstin, { path: ['gstin'], message: 'Enter the GSTIN of the shop' })
  .transform((v) => ({ ...v, address: orNull(v.address), phone: orNull(v.phone), email: orNull(v.email), gstin: orNull(v.gstin), stateCode: v.gstin ? v.gstin.slice(0, 2) : v.stateCode }));

export const billingSchema = z.object({ pricesIncludeTax: z.boolean(), roundOffEnabled: z.boolean(), negativeStock: z.enum(['ALLOW', 'WARN', 'BLOCK']), staffCanEditPrice: z.boolean() });

export const LABEL_LAYOUTS = { A4_65: 'A4 sheet, 65 labels', A4_24: 'A4 sheet, 24 labels', ROLL_50x25: 'Roll, 50 × 25 mm', ROLL_38x25: 'Roll, 38 × 25 mm' } as const;
export const printingSchema = z.object({
  receiptFormat: z.enum(['THERMAL_58', 'THERMAL_80', 'A4']), autoPrint: z.boolean(), invoiceFooter: zText(500).transform(orNull), bankDetails: zText(500).transform(orNull),
  upiId: z.string().trim().refine((s) => !s || /^[A-Za-z0-9._-]{2,100}@[A-Za-z][A-Za-z0-9.-]{1,60}$/.test(s), 'A UPI ID looks like shopname@bank').transform(orNull),
  labelLayout: z.enum(['A4_65', 'A4_24', 'ROLL_50x25', 'ROLL_38x25']),
});

export const otherSchema = z.object({
  whatsappGroupUrl: z.string().trim().max(200).refine((s) => !s || /^https:\/\/chat\.whatsapp\.com\/[A-Za-z0-9_-]+(\?[\w=&%.-]*)?$/.test(s), 'The link must start with https://chat.whatsapp.com/').transform(orNull),
  sessionIdleMinutes: z.string().trim().regex(/^\d{1,5}$/, 'Enter minutes from 30 to 1440').transform(Number).refine((n) => n >= 30 && n <= 1440, 'Enter minutes from 30 to 1440'),
});

const SETTINGS = {
  name: true, address: true, stateCode: true, phone: true, email: true, gstRegistered: true, gstin: true, logoMime: true,
  pricesIncludeTax: true, roundOffEnabled: true, negativeStock: true, staffCanEditPrice: true,
  receiptFormat: true, autoPrint: true, invoiceFooter: true, bankDetails: true, upiId: true, labelLayout: true, whatsappGroupUrl: true, sessionIdleMinutes: true,
} as const satisfies Prisma.BusinessSelect; // never the logo bytes
export type Settings = Prisma.BusinessGetPayload<{ select: typeof SETTINGS }>;

function adminOnly(actor: Actor) { if (!can(actor, 'settings.manage')) throw new AppError('NOT_ALLOWED', 'You do not have permission to do this.'); }

export const getSettings = (db: Db, businessId: string): Promise<Settings> => db.business.findUniqueOrThrow({ where: { id: businessId }, select: SETTINGS });
export const hasProducts = async (db: Db | Tx, businessId: string) => (await db.product.findFirst({ where: { businessId }, select: { id: true } })) !== null;

/** Saves any part of the settings that has been checked by one of the schemas above. */
export async function saveSettings(db: Db, actor: Actor, data: Partial<Omit<Settings, 'logoMime'>>) {
  adminOnly(actor);
  await inTx(db, async (tx) => {
    const old = await tx.business.findUniqueOrThrow({ where: { id: actor.businessId }, select: SETTINGS });
    const changed = (Object.keys(data) as (keyof typeof data)[]).filter((k) => data[k] !== undefined && data[k] !== old[k]);
    if (!changed.length) return;
    if (changed.includes('pricesIncludeTax') && await hasProducts(tx, actor.businessId))
      throw new AppError('CONFLICT', 'This cannot change once products exist: every price would change its meaning.', { pricesIncludeTax: 'Fixed, because products exist' });
    await tx.business.update({ where: { id: actor.businessId }, data });
    const pick = (o: Partial<Settings>) => Object.fromEntries(changed.map((k) => [k, o[k] ?? null])) as Prisma.InputJsonObject;
    await audit(tx, actor, 'settings.update', 'Settings', actor.businessId, { before: pick(old), after: pick(data) });
  });
}

// ── Logo ──
/** The picture type from its first bytes; the file name and the browser's word for it are not trusted. */
export function imageType(b: Uint8Array): 'image/png' | 'image/jpeg' | 'image/webp' | null {
  const at = (i: number, ...x: number[]) => x.every((v, k) => b[i + k] === v);
  if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'image/png';
  if (at(0, 0xff, 0xd8, 0xff)) return 'image/jpeg';
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return 'image/webp';
  return null;
}
/** null removes the logo. */
export async function saveLogo(db: Db, actor: Actor, bytes: Uint8Array<ArrayBuffer> | null) {
  adminOnly(actor);
  if (bytes && bytes.length > LOGO_MAX) throw new AppError('VALIDATION', 'The logo must be 1 MB or smaller.');
  const logoMime = bytes && imageType(bytes);
  if (bytes && !logoMime) throw new AppError('VALIDATION', 'Choose a PNG, JPEG or WebP picture.');
  await inTx(db, async (tx) => {
    const old = await tx.business.findUniqueOrThrow({ where: { id: actor.businessId }, select: { logoMime: true } });
    await tx.business.update({ where: { id: actor.businessId }, data: { logo: bytes, logoMime } });
    await audit(tx, actor, bytes ? 'settings.logo' : 'settings.logo_remove', 'Settings', actor.businessId, { before: { logo: old.logoMime }, after: { logo: logoMime, ...(bytes && { bytes: bytes.length }) } });
  });
}
export async function getLogo(db: Db, businessId: string) {
  const b = await db.business.findUnique({ where: { id: businessId }, select: { logo: true, logoMime: true } });
  return b?.logo && b.logoMime ? { bytes: b.logo, mime: b.logoMime } : null;
}

// ── Document numbers of the current financial year ──
export const SERIES = { INVOICE: 'Bills', CREDIT_NOTE: 'Sales returns (credit notes)', DEBIT_NOTE: 'Purchase returns (debit notes)' } as const;
export type SeriesKind = keyof typeof SERIES;
const KINDS = Object.keys(SERIES) as SeriesKind[];
// A GST document number has at most 16 characters: 10 for the prefix leaves room for 999999 documents a year.
export const seriesSchema = z.object({
  type: z.enum(['INVOICE', 'CREDIT_NOTE', 'DEBIT_NOTE']),
  prefix: z.string().trim().toUpperCase().max(10, 'Use 10 characters or fewer, so the full number stays within 16').regex(/^[A-Z0-9/-]*$/, 'Use only letters, digits, - and /'),
  next: z.string().trim().regex(/^\d{1,6}$/, 'Enter a number from 1 to 999999').transform(Number).refine((n) => n >= 1, 'Enter a number from 1 to 999999'),
});

async function hasIssued(db: Db | Tx, businessId: string, type: SeriesKind, fy: string) {
  const q = { where: { businessId, fyCode: fy }, select: { id: true } };
  return (type === 'INVOICE' ? await db.invoice.findFirst(q) : type === 'CREDIT_NOTE' ? await db.salesReturn.findFirst(q) : await db.purchaseReturn.findFirst(q)) !== null;
}
export async function getSeries(db: Db | Tx, businessId: string, now = new Date()) {
  const fy = fyCode(now), rows = await db.numberSeries.findMany({ where: { businessId, fyCode: fy } });
  const list = [];
  for (const type of KINDS) {
    const r = rows.find((x) => x.type === type), prefix = r?.prefix ?? await startPrefix(db, businessId, type, fy), next = r?.nextSeq ?? 1;
    list.push({ type, label: SERIES[type], prefix, next, example: formatDocNumber(prefix, next), prefixLocked: await hasIssued(db, businessId, type, fy) });
  }
  return { fy: `20${fy.slice(0, 2)}-${fy.slice(2)}`, list };
}
export async function saveSeries(db: Db, actor: Actor, v: z.output<typeof seriesSchema>, now = new Date()) {
  adminOnly(actor);
  const { businessId } = actor, fy = fyCode(now);
  await inTx(db, async (tx) => {
    // create all three, then lock them in one order: a bill being numbered (nextDocNumber) waits, or is waited for
    await tx.numberSeries.createMany({ skipDuplicates: true, data: (await getSeries(tx, businessId, now)).list.map((s) => ({ businessId, type: s.type, fyCode: fy, prefix: s.prefix })) });
    await tx.$queryRaw`SELECT id FROM "NumberSeries" WHERE "businessId" = ${businessId}::uuid AND "fyCode" = ${fy} ORDER BY id FOR UPDATE`;
    const { list } = await getSeries(tx, businessId, now), old = list.find((s) => s.type === v.type)!;
    if (v.next < old.next) throw new AppError('VALIDATION', `The next number can only go up. It is ${old.next} now.`, { next: `Must be ${old.next} or more` });
    if (v.prefix !== old.prefix) {
      if (old.prefixLocked) throw new AppError('CONFLICT', 'The prefix cannot change: numbers were already given with it this financial year.', { prefix: 'Fixed for this financial year' });
      if (list.some((s) => s.type !== v.type && s.prefix === v.prefix)) throw new AppError('VALIDATION', 'Bills, credit notes and debit notes need different prefixes.', { prefix: 'Already used by another document' });
    } else if (v.next === old.next) return;
    await tx.numberSeries.updateMany({ where: { businessId, type: v.type, fyCode: fy }, data: { prefix: v.prefix, nextSeq: v.next } });
    await audit(tx, actor, 'settings.series', 'Settings', businessId, { before: { document: old.label, prefix: old.prefix, next: old.next }, after: { document: old.label, prefix: v.prefix, next: v.next } });
  });
}

// ── Cash and bank accounts ──
export async function listAccounts(db: Db, businessId: string) {
  const list = await moneyAccounts(db, businessId);
  const opened = await db.journal.findMany({ where: { businessId, source: 'OPENING_BALANCE', sourceId: { in: list.map((a) => a.id) } }, select: { sourceId: true } });
  return list.map((a) => ({ ...a, hasOpening: opened.some((o) => o.sourceId === a.id) }));
}
export type AccountView = Awaited<ReturnType<typeof listAccounts>>[number];

export const accountSchema = z.object({ id: z.uuid().optional(), name: zText(60).min(1, 'Enter a name') });
export async function saveAccount(db: Db, actor: Actor, v: z.output<typeof accountSchema>): Promise<{ id: string }> {
  adminOnly(actor);
  const { businessId } = actor;
  await ensureAccounts(db, businessId);
  try {
    return await inTx(db, async (tx) => {
      const all = await tx.account.findMany({ where: { businessId, isMoney: true } });
      const old = v.id ? all.find((a) => a.id === v.id) : undefined;
      if (v.id && !old) throw new AppError('NOT_FOUND', 'This account was not found.');
      if (all.some((a) => a.id !== v.id && a.name.toLowerCase() === v.name.toLowerCase())) throw new AppError('VALIDATION', 'Another account has this name.', { name: 'Another account has this name' });
      if (old) {
        if (old.name === v.name) return { id: old.id };
        await tx.account.update({ where: { id: old.id }, data: { name: v.name } });
        await audit(tx, actor, 'account.rename', 'Account', old.id, { before: { name: old.name }, after: { name: v.name } });
        return { id: old.id };
      }
      const n = 1 + Math.max(0, ...all.map((a) => Number(/^BANK_(\d+)$/.exec(a.code)?.[1] ?? 0)));
      const a = await tx.account.create({ data: { businessId, code: `BANK_${n}`, name: v.name, type: 'ASSET', isMoney: true } });
      await audit(tx, actor, 'account.create', 'Account', a.id, { after: { name: v.name } });
      return { id: a.id };
    });
  } catch (e) {
    if (isUniqueViolation(e)) throw new AppError('CONFLICT', 'Another account was added at the same moment. Please try again.');
    throw e;
  }
}
async function moneyAccount(tx: Tx, businessId: string, id: string) {
  const a = await tx.account.findFirst({ where: { id, businessId, isMoney: true } });
  if (!a) throw new AppError('NOT_FOUND', 'This account was not found.');
  return a;
}
export async function setAccountActive(db: Db, actor: Actor, v: { id: string; active: boolean }) {
  adminOnly(actor);
  await inTx(db, async (tx) => {
    const a = await moneyAccount(tx, actor.businessId, v.id);
    if (a.code === 'CASH' && !v.active) throw new AppError('VALIDATION', 'Cash cannot be switched off.');
    if (a.active === v.active) return;
    await tx.account.update({ where: { id: a.id }, data: { active: v.active } });
    await audit(tx, actor, v.active ? 'account.activate' : 'account.deactivate', 'Account', a.id, { after: { name: a.name } });
  });
}
export const openingSchema = z.object({ id: z.uuid(), amount: zSignedMoney.refine((n) => n !== 0, 'Enter an amount') });
/** Once per account; a bank account may start below zero (overdraft). */
export async function setOpeningBalance(db: Db, actor: Actor, v: z.output<typeof openingSchema>) {
  adminOnly(actor);
  try {
    await inTx(db, async (tx) => {
      const a = await moneyAccount(tx, actor.businessId, v.id);
      if (a.code === 'CASH' && v.amount < 0) throw new AppError('VALIDATION', 'Cash cannot start below zero.', { amount: 'Cash cannot start below zero' });
      await postJournal(tx, { businessId: actor.businessId, date: new Date(), source: 'OPENING_BALANCE', sourceId: a.id, memo: 'Opening balance', entries: [{ accountId: a.id, amount: v.amount }, { account: 'OPENING_EQUITY', amount: -v.amount }] });
      await audit(tx, actor, 'account.opening', 'Account', a.id, { after: { name: a.name, openingBalance: dbMoney(v.amount) } });
    });
  } catch (e) {
    if (isUniqueViolation(e)) throw new AppError('CONFLICT', 'The opening balance of this account is already set.');
    throw e;
  }
}
