// Shop expenses (EXP-01..03). Admin only. Not deleted or edited: a mistake is cancelled with a reason.
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Prisma } from '@/generated/prisma/client';
import type { Db } from '@/server/db';
import { AppError } from '@/server/errors';
import { dayRange, dayStart, docDate, ymd } from '@/lib/dates';
import { gstinProblem } from '@/lib/gst';
import { dbMoney, paiseOf } from '@/lib/money';
import { audit, idempotent, inTx, zDate, zId, zMoney, zText, type Actor } from './core';
import { moneyAccountId, postJournal, reverseJournal } from './ledger';
import { zHow, zMoneyOrEmpty } from './purchases';

const DEFAULTS = ['Rent', 'Salary', 'Electricity', 'Transport', 'Other'];
export const expenseSchema = zHow.omit({ reference: true }).extend({
  clientRequestId: zId, date: zDate, category: zText(40).min(1, 'Choose a category'),
  amount: zMoney.refine((n) => n > 0, 'Enter an amount above zero'), // everything paid, GST included
  gst: zMoneyOrEmpty, // the GST inside that amount
  gstin: zText(15).transform((s) => s.toUpperCase()), note: zText(200),
});
export type ExpenseInput = z.output<typeof expenseSchema>;

export async function expenseCategories(db: Db, businessId: string): Promise<string[]> {
  const load = () => db.expenseCategory.findMany({ where: { businessId }, orderBy: { name: 'asc' }, select: { name: true } });
  let rows = await load();
  if (!rows.length) {
    await db.expenseCategory.createMany({ skipDuplicates: true, data: DEFAULTS.map((name) => ({ businessId, name })) });
    rows = await load();
  }
  return rows.map((r) => r.name);
}

export async function createExpense(db: Db, actor: Actor, v: ExpenseInput): Promise<{ id: string }> {
  const businessId = actor.businessId;
  const find = () => db.expense.findUnique({ where: { businessId_clientRequestId: { businessId, clientRequestId: v.clientRequestId } }, select: { id: true } });
  return idempotent(find, () => inTx(db, async (tx) => {
    if (v.date > ymd()) throw new AppError('VALIDATION', 'The date cannot be in the future.', { date: 'This date is in the future' });
    const shop = await tx.business.findUniqueOrThrow({ where: { id: businessId }, select: { gstRegistered: true, stateCode: true } });
    if ((v.gst ?? 0) >= v.amount) throw new AppError('VALIDATION', 'The GST must be less than the amount paid.', { gst: 'More than the amount' });
    const problem = v.gstin ? gstinProblem(v.gstin) : null;
    if (problem) throw new AppError('VALIDATION', problem, { gstin: problem });
    const gst = shop.gstRegistered ? v.gst ?? 0 : 0; // a shop without GST cannot claim it: it is part of the cost
    if (gst && !v.gstin) throw new AppError('VALIDATION', "Enter the supplier's GSTIN to claim this GST, or leave the GST empty.", { gstin: 'Needed to claim GST' });

    const same = await tx.expenseCategory.findFirst({ where: { businessId, name: { equals: v.category, mode: 'insensitive' } } });
    if (!same) await tx.expenseCategory.createMany({ skipDuplicates: true, data: [{ businessId, name: v.category }] });
    const category = same ?? await tx.expenseCategory.findUniqueOrThrow({ where: { businessId_name: { businessId, name: v.category } } });

    const accountId = await moneyAccountId(tx, businessId, v.mode, v.accountId), id = randomUUID(), date = docDate(v.date), net = v.amount - gst;
    await tx.expense.create({ data: {
      id, businessId, categoryId: category.id, date, amount: dbMoney(net), gstAmount: dbMoney(gst), supplierGstin: v.gstin || null, mode: v.mode, accountId,
      note: v.note || null, clientRequestId: v.clientRequestId, createdById: actor.id,
    } });
    const interState = gst > 0 && v.gstin.slice(0, 2) !== shop.stateCode, half = Math.ceil(gst / 2);
    await postJournal(tx, { businessId, date, source: 'EXPENSE', sourceId: id, memo: category.name, entries: [
      { account: 'EXPENSES', amount: net },
      ...(interState ? [{ account: 'GST_IN_IGST' as const, amount: gst }] : [{ account: 'GST_IN_CGST' as const, amount: half }, { account: 'GST_IN_SGST' as const, amount: gst - half }]),
      { accountId, amount: -v.amount },
    ] });
    await audit(tx, actor, 'expense.create', 'Expense', id, { after: { category: category.name, amount: dbMoney(v.amount), gst: dbMoney(gst) } });
    return { id };
  }));
}

export async function cancelExpense(db: Db, actor: Actor, v: { id: string; reason: string }): Promise<{ id: string }> {
  return inTx(db, async (tx) => {
    const n = await tx.expense.updateMany({ where: { id: v.id, businessId: actor.businessId, status: 'FINAL' }, data: { status: 'CANCELLED', cancelledAt: new Date(), cancelReason: v.reason } });
    if (n.count !== 1) throw new AppError('ALREADY_CANCELLED', 'This expense was not found or is already cancelled.');
    await reverseJournal(tx, actor.businessId, 'EXPENSE', v.id);
    await audit(tx, actor, 'expense.cancel', 'Expense', v.id, { after: { reason: v.reason } });
    return { id: v.id };
  });
}

export const EXPENSE_PAGE = 25;
export async function listExpenses(db: Db, businessId: string, f: { category?: string; from?: string; to?: string; page: number }) {
  const where: Prisma.ExpenseWhereInput = {
    businessId, ...(f.category && { category: { name: f.category } }),
    date: { ...(f.from && { gte: dayStart(f.from) }), ...(f.to && { lt: dayRange(f.to, f.to).lt }) },
  };
  const [count, rows, sum] = await Promise.all([
    db.expense.count({ where }),
    db.expense.findMany({ where, orderBy: [{ date: 'desc' }, { createdAt: 'desc' }], take: EXPENSE_PAGE, skip: (f.page - 1) * EXPENSE_PAGE, include: { category: true, account: { select: { name: true } }, createdBy: { select: { name: true } } } }),
    db.expense.aggregate({ where: { ...where, status: 'FINAL' }, _sum: { amount: true, gstAmount: true } }),
  ]);
  return {
    count, amount: paiseOf(sum._sum.amount), gst: paiseOf(sum._sum.gstAmount),
    rows: rows.map((e) => ({
      id: e.id, date: e.date, category: e.category.name, amount: paiseOf(e.amount), gst: paiseOf(e.gstAmount), gstin: e.supplierGstin ?? '', mode: e.mode, account: e.account.name,
      note: e.note ?? '', by: e.createdBy.name, cancelled: e.status === 'CANCELLED', cancelReason: e.cancelReason ?? '',
    })),
  };
}
export type ExpenseRow = Awaited<ReturnType<typeof listExpenses>>['rows'][number];
