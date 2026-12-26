// Money received from customers and paid to suppliers, and who still owes what (PAY-01..05). Staff: customers only.
import { z } from 'zod';
import { Prisma } from '@/generated/prisma/client';
import type { PaymentMode } from '@/generated/prisma/enums';
import type { Db, Tx } from '@/server/db';
import { AppError } from '@/server/errors';
import { can } from '@/server/auth/permissions';
import { addDays, dayRange, dayStart, docDate, ymd } from '@/lib/dates';
import { dbMoney, paiseOf, rupees } from '@/lib/money';
import { audit, idempotent, inTx, zDate, zId, zMode, zMoney, zReason, zText, type Actor } from './core';
import { partyBalances } from './ledger';
import { cancelPaymentTx, postPayment } from './money-in-out';

export type Kind = 'CUSTOMER' | 'SUPPLIER';
export const paymentSchema = z.object({
  clientRequestId: zId, partyId: zId, date: zDate, amount: zMoney.refine((n) => n > 0, 'Enter an amount above zero'), mode: zMode, accountId: zId.nullish(), reference: zText(60),
  /** Null = oldest unpaid bills first. Otherwise exactly these bills; the rest stays as an advance. */
  allocations: z.array(z.object({ billId: zId, amount: zMoney })).max(500).refine((a) => new Set(a.map((x) => x.billId)).size === a.length, 'A bill is listed twice').nullable(),
});
export type PaymentFormInput = z.output<typeof paymentSchema>;
export const cancelSchema = z.object({ id: zId, reason: zReason });

function mustSee(actor: Actor, kind: Kind) {
  if (!can({ role: actor.role }, kind === 'CUSTOMER' ? 'payment.receive' : 'payment.pay')) throw new AppError('NOT_ALLOWED', 'You do not have permission to do this.');
}

/** Unpaid bills as one shape: id, party, number, ref, date, due. Due = total − returned − paid (TEAM_PLAN). */
const UNPAID: Record<Kind, Prisma.Sql> = {
  CUSTOMER: Prisma.sql`SELECT id, "businessId" AS b, "partyId" AS party, number, '' AS ref, date, "createdAt" AS at, "grandTotal" - "amountReturned" - "amountPaid" AS due
    FROM "Invoice" WHERE status = 'FINAL' AND "partyId" IS NOT NULL AND "grandTotal" > "amountReturned" + "amountPaid"`,
  SUPPLIER: Prisma.sql`SELECT id, "businessId" AS b, "supplierId" AS party, number, COALESCE("supplierBillNo", '') AS ref, "billDate" AS date, "createdAt" AS at, "grandTotal" - "amountReturned" - "amountPaid" AS due
    FROM "Purchase" WHERE status = 'FINAL' AND "grandTotal" > "amountReturned" + "amountPaid"`,
};

export interface OpenBill { id: string; number: string; ref: string; date: Date; due: number }
async function openBills(db: Db | Tx, businessId: string, kind: Kind, partyId: string): Promise<OpenBill[]> {
  const rows = await db.$queryRaw<{ id: string; number: string; ref: string; date: Date; due: Prisma.Decimal }[]>`
    SELECT id, number, ref, date, due FROM (${UNPAID[kind]}) x WHERE b = ${businessId}::uuid AND party = ${partyId}::uuid ORDER BY date, at, id`;
  return rows.map((r) => ({ ...r, due: paiseOf(r.due) }));
}

/** For the payment form: balance and unpaid bills, oldest first. */
export async function partyDues(db: Db, actor: Actor, kind: Kind, partyId: string) {
  mustSee(actor, kind);
  const party = await db.party.findFirst({ where: { id: partyId, businessId: actor.businessId, kind }, select: { id: true, name: true, phone: true } });
  if (!party) throw new AppError('NOT_FOUND', `This ${kind.toLowerCase()} was not found.`);
  return { id: party.id, name: party.name, phone: party.phone ?? '', balance: (await partyBalances(db, actor.businessId, kind, [partyId])).get(partyId) ?? 0, bills: await openBills(db, actor.businessId, kind, partyId) };
}
export type PartyDues = Awaited<ReturnType<typeof partyDues>>;

/** Payments of one party queue here. NO KEY UPDATE lets new bills for the party carry on. */
const lockParty = (tx: Tx, businessId: string, kind: Kind, id: string) =>
  tx.$queryRaw<{ name: string }[]>`SELECT name FROM "Party" WHERE id = ${id}::uuid AND "businessId" = ${businessId}::uuid AND kind = ${kind}::"PartyKind" FOR NO KEY UPDATE`;

async function settle(db: Db, actor: Actor, kind: Kind, v: PaymentFormInput): Promise<{ id: string }> {
  mustSee(actor, kind);
  const businessId = actor.businessId;
  const find = (c: Db | Tx) => c.payment.findUnique({ where: { businessId_clientRequestId: { businessId, clientRequestId: v.clientRequestId } }, select: { id: true } });
  return idempotent(() => find(db), () => inTx(db, async (tx) => {
    if (v.date > ymd()) throw new AppError('VALIDATION', 'The date cannot be in the future.', { date: 'This date is in the future' });
    const [party] = await lockParty(tx, businessId, kind, v.partyId);
    if (!party) throw new AppError('NOT_FOUND', `This ${kind.toLowerCase()} was not found.`);
    const done = await find(tx); // the same click, finished while this one waited
    if (done) return done;
    const bills = await openBills(tx, businessId, kind, v.partyId), use: { bill: OpenBill; amount: number }[] = [];
    if (v.allocations) {
      for (const a of v.allocations) {
        if (!a.amount) continue;
        const bill = bills.find((b) => b.id === a.billId);
        if (!bill) throw new AppError('CONFLICT', 'One of these bills is already paid or was cancelled. Reload and try again.');
        if (a.amount > bill.due) throw new AppError('VALIDATION', `Only ${rupees(bill.due)} is still due on ${bill.number}.`);
        use.push({ bill, amount: a.amount });
      }
      if (use.reduce((s, u) => s + u.amount, 0) > v.amount) throw new AppError('VALIDATION', 'The amounts on the bills add up to more than the payment.');
    } else {
      let left = v.amount;
      for (const bill of bills) { const amount = Math.min(left, bill.due); if (!amount) break; use.push({ bill, amount }); left -= amount; }
    }
    const pay = await postPayment(tx, actor, {
      direction: kind === 'CUSTOMER' ? 'IN' : 'OUT', side: kind, partyId: v.partyId, date: docDate(v.date), amount: v.amount, mode: v.mode, accountId: v.accountId, reference: v.reference,
      clientRequestId: v.clientRequestId, allocations: use.map((u) => ({ ...(kind === 'CUSTOMER' ? { invoiceId: u.bill.id } : { purchaseId: u.bill.id }), amount: u.amount })),
    });
    await audit(tx, actor, kind === 'CUSTOMER' ? 'payment.receive' : 'payment.pay', 'Payment', pay.id, { after: { party: party.name, amount: dbMoney(v.amount), mode: v.mode, bills: use.map((u) => u.bill.number) } });
    return { id: pay.id };
  }));
}
export const receivePayment = (db: Db, actor: Actor, v: PaymentFormInput) => settle(db, actor, 'CUSTOMER', v);
export const makePayment = (db: Db, actor: Actor, v: PaymentFormInput) => settle(db, actor, 'SUPPLIER', v);

/** Admin only. Payments that belong to a bill are cancelled with that bill (cancelPaymentTx refuses them). */
export async function cancelPayment(db: Db, actor: Actor, v: z.output<typeof cancelSchema>): Promise<{ id: string }> {
  mustSee(actor, 'SUPPLIER');
  return inTx(db, async (tx) => {
    const p = await tx.payment.findFirst({ where: { id: v.id, businessId: actor.businessId }, select: { partyId: true, party: { select: { kind: true } } } });
    if (!p) throw new AppError('NOT_FOUND', 'This payment was not found.');
    if (p.partyId) await lockParty(tx, actor.businessId, p.party!.kind, p.partyId); // same order as new payments: party, then its bills
    await cancelPaymentTx(tx, actor, v.id, v.reason);
    return { id: v.id };
  });
}

// ── Reading ──────────────────────────────────────────────────
export const PAYMENT_PAGE = 25;
export interface PaymentFilter { partyId?: string; direction?: 'IN' | 'OUT'; mode?: PaymentMode; from?: string; to?: string; page: number }
/** Billing Staff: only what they recorded themselves, never the shop's takings (PRODUCT_REQUIREMENTS §3). */
export async function listPayments(db: Db, actor: Actor, f: PaymentFilter) {
  const where: Prisma.PaymentWhereInput = {
    businessId: actor.businessId, partyId: f.partyId, direction: f.direction, mode: f.mode,
    date: { ...(f.from && { gte: dayStart(f.from) }), ...(f.to && { lt: dayRange(f.to, f.to).lt }) },
    ...(!can({ role: actor.role }, 'payment.pay') && { createdById: actor.id, OR: [{ partyId: null }, { party: { kind: 'CUSTOMER' } }] }),
  };
  const [count, rows, sums] = await Promise.all([
    db.payment.count({ where }),
    db.payment.findMany({
      where, orderBy: [{ date: 'desc' }, { createdAt: 'desc' }], take: PAYMENT_PAGE, skip: (f.page - 1) * PAYMENT_PAGE,
      include: {
        party: { select: { name: true, kind: true } }, account: { select: { name: true } }, createdBy: { select: { name: true } }, invoice: { select: { number: true } }, purchase: { select: { number: true } },
        salesReturn: { select: { number: true } }, purchaseReturn: { select: { number: true } }, allocations: { include: { invoice: { select: { number: true } }, purchase: { select: { number: true } } } },
      },
    }),
    db.payment.groupBy({ by: ['direction'], where: { AND: [where, { status: 'FINAL' }] }, _sum: { amount: true } }),
  ]);
  const total = (d: 'IN' | 'OUT') => paiseOf(sums.find((s) => s.direction === d)?._sum.amount);
  return {
    count, received: total('IN'), paid: total('OUT'),
    rows: rows.map((p) => {
      const doc = p.invoice ?? p.purchase ?? p.salesReturn ?? p.purchaseReturn;
      return {
        id: p.id, date: p.date, direction: p.direction, party: p.party?.name ?? 'Walk-in customer', kind: p.party?.kind ?? ('CUSTOMER' as Kind), amount: paiseOf(p.amount), mode: p.mode, account: p.account.name,
        reference: p.reference ?? '', by: p.createdBy.name, cancelled: p.status === 'CANCELLED', cancelReason: p.cancelReason ?? '', canCancel: p.status === 'FINAL' && !doc,
        bills: doc ? [doc.number ?? ''] : p.allocations.map((a) => (a.invoice ?? a.purchase)?.number ?? ''),
        unapplied: doc ? 0 : paiseOf(p.amount) - p.allocations.reduce((s, a) => s + paiseOf(a.amount), 0),
      };
    }),
  };
}
export type PaymentRow = Awaited<ReturnType<typeof listPayments>>['rows'][number];

export interface OutstandingRow { id: string; name: string; phone: string; d30: number; d60: number; d90: number; older: number; other: number; total: number }
/** Unpaid bills by age (days since the bill date, India time). `other` = opening balance still owed minus money not applied to a bill,
 *  so every total is exactly the balance in the ledger. */
export async function outstanding(db: Db, actor: Actor, kind: Kind, today = ymd()) {
  mustSee(actor, kind);
  const since = (days: number) => dayStart(addDays(today, -days)).toISOString(), b = actor.businessId;
  type Sum = Prisma.Decimal | null;
  const [bills, balances] = await Promise.all([
    db.$queryRaw<{ party: string; d30: Sum; d60: Sum; d90: Sum; older: Sum }[]>`
      SELECT party, SUM(due) FILTER (WHERE date >= ${since(30)}::timestamp) AS d30,
        SUM(due) FILTER (WHERE date < ${since(30)}::timestamp AND date >= ${since(60)}::timestamp) AS d60,
        SUM(due) FILTER (WHERE date < ${since(60)}::timestamp AND date >= ${since(90)}::timestamp) AS d90,
        SUM(due) FILTER (WHERE date < ${since(90)}::timestamp) AS older
      FROM (${UNPAID[kind]}) x WHERE b = ${b}::uuid GROUP BY party`,
    partyBalances(db, b, kind),
  ]);
  const by = new Map(bills.map((r) => [r.party, r]));
  const ids = [...new Set([...by.keys(), ...[...balances].filter(([, n]) => n !== 0).map(([id]) => id)])];
  const parties = await db.party.findMany({ where: { businessId: b, id: { in: ids } }, select: { id: true, name: true, phone: true } });
  const rows = parties.map((p): OutstandingRow => {
    const x = by.get(p.id), d30 = paiseOf(x?.d30), d60 = paiseOf(x?.d60), d90 = paiseOf(x?.d90), older = paiseOf(x?.older), total = balances.get(p.id) ?? 0;
    return { id: p.id, name: p.name, phone: p.phone ?? '', d30, d60, d90, older, other: total - d30 - d60 - d90 - older, total };
  }).sort((x, y) => y.total - x.total || x.name.localeCompare(y.name));
  const sum = (k: 'd30' | 'd60' | 'd90' | 'older' | 'other' | 'total') => rows.reduce((a, r) => a + r[k], 0);
  return { rows, totals: { d30: sum('d30'), d60: sum('d60'), d90: sum('d90'), older: sum('older'), other: sum('other'), total: sum('total') } };
}

/** Cash and bank choices for payment forms, without balances (Staff may use this). */
export async function bankChoices(db: Db, businessId: string) {
  return db.account.findMany({ where: { businessId, isMoney: true, active: true, code: { not: 'CASH' } }, orderBy: { code: 'asc' }, select: { id: true, name: true } });
}
