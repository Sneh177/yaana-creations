// Customers and suppliers (PTY-01..04). A balance is never stored: it is the sum of the party's AR/AP ledger entries.
import { z } from 'zod';
import type { Prisma } from '@/generated/prisma/client';
import type { Db } from '@/server/db';
import { AppError } from '@/server/errors';
import { can } from '@/server/auth/permissions';
import { dbMoney, parsePaise, paiseOf } from '@/lib/money';
import { addDays, dayRange, dayStart, isYmd, ymd } from '@/lib/dates';
import { gstinProblem, STATES } from '@/lib/gst';
import { audit, inTx, isUniqueViolation, zText, type Actor } from './core';
import { partyBalances, postJournal } from './ledger';

export type PartyKind = 'CUSTOMER' | 'SUPPLIER';
export const PAGE_SIZE = 25;

/** An amount that may be negative ("-500": the other side owes). Empty = 0. */
export const zSignedMoney = z.string().trim().transform((s, ctx) => {
  if (!s) return 0;
  const n = parsePaise(s.replace(/^[-−]/, ''));
  if (n === null) { ctx.addIssue({ code: 'custom', message: 'Enter an amount in rupees, like 120 or 99.50' }); return z.NEVER; }
  return /^[-−]/.test(s) && n ? -n : n;
});
/** "+91 98250-12345" and "098250 12345" are one number: 9825012345. Empty stays empty. */
export const zPhone = z.string().trim().max(30).transform((s) => s.replace(/[\s().-]/g, '').replace(/^(?:\+?91(?=\d{10}$)|0(?=\d{10}$))/, ''))
  .refine((s) => !s || /^\d{10}$/.test(s), 'Enter a 10-digit phone number');
export const zGstin = z.string().trim().toUpperCase().superRefine((g, ctx) => { const p = g && gstinProblem(g); if (p) ctx.addIssue({ code: 'custom', message: p }); });

export const partySchema = z.object({
  id: z.uuid().optional(), kind: z.enum(['CUSTOMER', 'SUPPLIER']), name: zText(120).min(1, 'Enter a name'), phone: zPhone, gstin: zGstin,
  stateCode: z.string().trim().refine((s) => !s || Object.hasOwn(STATES, s), 'Choose a state'), address: zText(500), openingBalance: zSignedMoney,
  groupInviteOk: z.boolean().optional(), // left out = unchanged
});
export type PartyInput = z.output<typeof partySchema>;

const notAllowed = () => new AppError('NOT_ALLOWED', 'You do not have permission to do this.');
const missing = () => new AppError('NOT_FOUND', 'This customer or supplier was not found.');

/** Adds or edits. Staff: customers only; never an opening balance, or the GSTIN of an existing customer. */
export async function saveParty(db: Db, actor: Actor, v: PartyInput): Promise<{ id: string }> {
  if (!can(actor, v.kind === 'CUSTOMER' ? 'customer.manage' : 'supplier.manage')) throw notAllowed();
  const admin = actor.role === 'ADMIN', { businessId } = actor;
  const data = {
    name: v.name, phone: v.phone || null, gstin: v.gstin || null, stateCode: (v.gstin ? v.gstin.slice(0, 2) : v.stateCode) || null, address: v.address || null,
    ...(v.kind === 'CUSTOMER' && v.groupInviteOk !== undefined && { groupInviteOk: v.groupInviteOk }),
  };
  try {
    return await inTx(db, async (tx) => {
      if (v.id) {
        const old = await tx.party.findFirst({ where: { id: v.id, businessId, kind: v.kind } });
        if (!old) throw missing();
        if (!admin && data.gstin !== old.gstin) throw new AppError('NOT_ALLOWED', 'Only an Admin can change the GSTIN of a customer.', { gstin: 'Only an Admin can change this' });
        if (v.openingBalance !== 0 && v.openingBalance !== paiseOf(old.openingBalance)) throw new AppError('VALIDATION', 'The opening balance can be set only when adding.', { openingBalance: 'Can be set only when adding' });
        const changed = (Object.keys(data) as (keyof typeof data)[]).filter((k) => data[k] !== old[k]);
        if (!changed.length) return { id: old.id };
        await tx.party.update({ where: { id: old.id }, data });
        const pick = (o: Partial<Record<string, unknown>>) => Object.fromEntries(changed.map((k) => [k, o[k] ?? null])) as Prisma.InputJsonObject;
        await audit(tx, actor, 'party.update', 'Party', old.id, { before: { name: old.name, ...pick(old) }, after: { name: data.name, ...pick(data) } });
        return { id: old.id };
      }
      if (!admin && v.openingBalance !== 0) throw new AppError('NOT_ALLOWED', 'Only an Admin can set an opening balance.', { openingBalance: 'Only an Admin can set this' });
      const openingBalance = dbMoney(v.openingBalance);
      const p = await tx.party.create({ data: { ...data, businessId, kind: v.kind, openingBalance } });
      const customer = v.kind === 'CUSTOMER', debit = customer ? v.openingBalance : -v.openingBalance;
      await postJournal(tx, { businessId, date: new Date(), source: 'OPENING_BALANCE', sourceId: p.id, memo: 'Opening balance', entries: [
        { account: customer ? 'AR' : 'AP', partyId: p.id, amount: debit }, { account: 'OPENING_EQUITY', amount: -debit },
      ] });
      await audit(tx, actor, 'party.create', 'Party', p.id, { after: { kind: v.kind, ...data, openingBalance } });
      return { id: p.id };
    });
  } catch (e) {
    if (!isUniqueViolation(e)) throw e;
    const other = await db.party.findFirst({ where: { businessId, kind: v.kind, phone: data.phone }, select: { name: true, active: true } });
    const message = `This phone number is already used by ${other?.name ?? 'someone else'}${other && !other.active ? ' (not active)' : ''}`;
    throw new AppError('CONFLICT', `${message}.`, { phone: message });
  }
}

export async function setPartyActive(db: Db, actor: Actor, v: { id: string; active: boolean }) {
  if (actor.role !== 'ADMIN') throw notAllowed();
  await inTx(db, async (tx) => {
    const p = await tx.party.findFirst({ where: { id: v.id, businessId: actor.businessId } });
    if (!p) throw missing();
    if (p.active === v.active) return;
    await tx.party.update({ where: { id: p.id }, data: { active: v.active } });
    await audit(tx, actor, v.active ? 'party.activate' : 'party.deactivate', 'Party', p.id, { after: { name: p.name } });
  });
}

const view = (p: Prisma.PartyGetPayload<object>, balance: number) => ({
  id: p.id, kind: p.kind, name: p.name, phone: p.phone ?? '', gstin: p.gstin ?? '', stateCode: p.stateCode ?? '', address: p.address ?? '',
  active: p.active, groupInviteOk: p.groupInviteOk, balance,
});
export type PartyView = ReturnType<typeof view>;

export type PartyShow = 'active' | 'due' | 'inactive';
export async function listParties(db: Db, businessId: string, kind: PartyKind, f: { text?: string; show?: PartyShow; page?: number }) {
  const t = f.text?.trim() ?? '', show = f.show ?? 'active', digits = t.replace(/\D/g, '');
  const all = await partyBalances(db, businessId, kind);
  const where: Prisma.PartyWhereInput = {
    businessId, kind, ...(show === 'due' ? { id: { in: [...all].filter(([, b]) => b !== 0).map(([id]) => id) } } : { active: show === 'active' }),
    ...(t && { OR: [{ name: { contains: t, mode: 'insensitive' } }, { gstin: { contains: t, mode: 'insensitive' } }, ...(digits ? [{ phone: { contains: digits } }] : [])] }),
  };
  const page = Math.max(1, f.page ?? 1), values = [...all.values()];
  const [total, rows] = await Promise.all([
    db.party.count({ where }),
    db.party.findMany({ where, orderBy: [{ name: 'asc' }, { id: 'asc' }], skip: (page - 1) * PAGE_SIZE, take: PAGE_SIZE }),
  ]);
  return {
    total, rows: rows.map((p) => view(p, all.get(p.id) ?? 0)),
    owed: values.reduce((a, b) => a + Math.max(0, b), 0), advance: values.reduce((a, b) => a + Math.max(0, -b), 0),
  };
}

export async function getParty(db: Db, businessId: string, kind: PartyKind, id: string): Promise<PartyView | null> {
  if (!z.uuid().safeParse(id).success) return null;
  const p = await db.party.findFirst({ where: { id, businessId, kind } });
  return p && view(p, (await partyBalances(db, businessId, kind, [id])).get(id) ?? 0);
}

// ── Bills, returns and payments of one party ──
export interface DocRow { id: string; date: Date; number: string; total: number; due: number | null; cancelled: boolean; note: string }
export type DocTab = 'bills' | 'returns' | 'payments';
const MODES = { CASH: 'Cash', UPI: 'UPI', CARD: 'Card', BANK: 'Bank' } as const;
type Who = { id: string; kind: PartyKind };

export async function partyDocs(db: Db, businessId: string, party: Who, tab: DocTab, page = 1): Promise<{ total: number; rows: DocRow[] }> {
  const slice = { skip: (Math.max(1, page) - 1) * PAGE_SIZE, take: PAGE_SIZE }, q = { orderBy: [{ date: 'desc' as const }, { id: 'desc' as const }], ...slice };
  const customer = party.kind === 'CUSTOMER';
  const bill = (d: { grandTotal: Prisma.Decimal; amountPaid: Prisma.Decimal; amountReturned: Prisma.Decimal; status: string }) =>
    ({ total: paiseOf(d.grandTotal), cancelled: d.status === 'CANCELLED', due: d.status === 'FINAL' ? paiseOf(d.grandTotal) - paiseOf(d.amountReturned) - paiseOf(d.amountPaid) : 0 });
  if (tab === 'bills' && customer) {
    const where = { businessId, partyId: party.id, status: { not: 'HELD' as const } };
    const [total, rows] = await Promise.all([db.invoice.count({ where }), db.invoice.findMany({ where, ...q })]);
    return { total, rows: rows.map((d) => ({ id: d.id, date: d.date, number: d.number ?? '', note: '', ...bill(d) })) };
  }
  if (tab === 'bills') {
    const where = { businessId, supplierId: party.id };
    const [total, rows] = await Promise.all([db.purchase.count({ where }), db.purchase.findMany({ where, ...slice, orderBy: [{ billDate: 'desc' }, { id: 'desc' }] })]);
    return { total, rows: rows.map((d) => ({ id: d.id, date: d.billDate, number: d.number, note: d.supplierBillNo ? `Supplier bill ${d.supplierBillNo}` : '', ...bill(d) })) };
  }
  if (tab === 'returns' && customer) {
    const where = { businessId, invoice: { partyId: party.id } };
    const [total, rows] = await Promise.all([db.salesReturn.count({ where }), db.salesReturn.findMany({ where, ...q, include: { invoice: { select: { number: true } } } })]);
    return { total, rows: rows.map((d) => ({ id: d.id, date: d.date, number: d.number, total: paiseOf(d.total), due: null, cancelled: false, note: `Bill ${d.invoice.number}` })) };
  }
  if (tab === 'returns') {
    const where = { businessId, purchase: { supplierId: party.id } };
    const [total, rows] = await Promise.all([db.purchaseReturn.count({ where }), db.purchaseReturn.findMany({ where, ...q, include: { purchase: { select: { number: true } } } })]);
    return { total, rows: rows.map((d) => ({ id: d.id, date: d.date, number: d.number, total: paiseOf(d.total), due: null, cancelled: false, note: `Purchase ${d.purchase.number}` })) };
  }
  const where = { businessId, partyId: party.id };
  const [total, rows] = await Promise.all([db.payment.count({ where }), db.payment.findMany({ where, ...q })]);
  return { total, rows: rows.map((d) => ({ id: d.id, date: d.date, number: d.direction === 'IN' ? 'Received' : 'Paid', total: paiseOf(d.amount), due: null, cancelled: d.status === 'CANCELLED', note: [MODES[d.mode], d.reference].filter(Boolean).join(' · ') })) };
}

// ── Statement ──
export interface StatementRow { date: Date; text: string; up: number; down: number; balance: number }
export interface Statement { from: string; to: string; opening: number; closing: number; rows: StatementRow[]; up: number; down: number }

/** Every ledger entry of the party in the range, with a running balance. `up` raises what is owed, `down` lowers it. */
export async function partyStatement(db: Db, businessId: string, party: Who, from: string, to: string): Promise<Statement> {
  const sign = party.kind === 'CUSTOMER' ? 1 : -1;
  const mine = { partyId: party.id, party: { businessId }, account: { code: party.kind === 'CUSTOMER' ? 'AR' : 'AP' } };
  const [sum, entries] = await Promise.all([
    db.ledgerEntry.aggregate({ where: { ...mine, journal: { date: { lt: dayStart(from) } } }, _sum: { debit: true, credit: true } }),
    db.ledgerEntry.findMany({ where: { ...mine, journal: { date: dayRange(from, to) } }, include: { journal: true }, orderBy: [{ journal: { date: 'asc' } }, { journal: { createdAt: 'asc' } }, { id: 'asc' }] }),
  ]);
  const where = (s: string) => ({ businessId, id: { in: entries.filter((e) => e.journal.source === s).map((e) => e.journal.sourceId) } });
  const [inv, sret, pur, pret, pay] = await Promise.all([
    db.invoice.findMany({ where: where('INVOICE'), select: { id: true, number: true } }),
    db.salesReturn.findMany({ where: where('SALES_RETURN'), select: { id: true, number: true } }),
    db.purchase.findMany({ where: where('PURCHASE'), select: { id: true, number: true, supplierBillNo: true } }),
    db.purchaseReturn.findMany({ where: where('PURCHASE_RETURN'), select: { id: true, number: true } }),
    db.payment.findMany({ where: where('PAYMENT'), select: { id: true, direction: true, mode: true, reference: true } }),
  ]);
  const names = new Map<string, string>([
    ...inv.map((d) => [d.id, `Bill ${d.number}`] as const),
    ...[...sret, ...pret].map((d) => [d.id, `Return ${d.number}`] as const),
    ...pur.map((d) => [d.id, `Purchase ${d.number}${d.supplierBillNo ? ` (bill ${d.supplierBillNo})` : ''}`] as const),
    ...pay.map((d) => [d.id, [`Payment ${d.direction === 'IN' ? 'received' : 'made'}`, MODES[d.mode], d.reference].filter(Boolean).join(' · ')] as const),
  ]);
  const opening = sign * (paiseOf(sum._sum.debit) - paiseOf(sum._sum.credit)) || 0; // || 0: never −0
  let balance = opening, up = 0, down = 0;
  const rows = entries.map((e): StatementRow => {
    const change = sign * (paiseOf(e.debit) - paiseOf(e.credit)), j = e.journal, plus = Math.max(0, change), minus = Math.max(0, -change);
    balance += change; up += plus; down += minus;
    const name = j.source === 'OPENING_BALANCE' ? 'Opening balance' : names.get(j.sourceId) ?? 'Other entry';
    return { date: j.date, text: j.isReversal ? `${name} (cancelled)` : name, up: plus, down: minus, balance };
  });
  return { from, to, opening, closing: balance, rows, up, down };
}

/** Plain words for a balance, from the shop's side. */
export const balanceWords = (kind: PartyKind, b: number) => (b === 0 ? 'Settled' : b > 0 === (kind === 'CUSTOMER') ? 'They owe us' : 'We owe them');
/** The asked range when it is valid, otherwise the last 90 days up to today. */
export function rangeOf(from: string | null | undefined, to: string | null | undefined) {
  const f = from && isYmd(from) ? from : addDays(ymd(), -89), t = to && isYmd(to) ? to : ymd();
  return f <= t ? { from: f, to: t } : { from: addDays(ymd(), -89), to: ymd() };
}
