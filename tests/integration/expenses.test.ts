// Expenses (EXP-01..03; T29). Real database, real triggers.
import { randomUUID as uuid } from 'node:crypto';
import { afterAll, beforeEach, expect, it } from 'vitest';
import type { Actor } from '@/server/services/core';
import { reconcile } from '@/server/services/catalog';
import { cancelExpense, createExpense, expenseCategories, expenseSchema, listExpenses } from '@/server/services/expenses';
import { can } from '@/server/auth/permissions';
import { gstinProblem } from '@/lib/gst';
import { paiseOf } from '@/lib/money';
import { addDays, ymd } from '@/lib/dates';
import { makeBusiness, makeUser, testDb, wipe } from '../helpers';

const db = testDb(); let b = '', actor: Actor;
beforeEach(async () => { await wipe(db); b = (await makeBusiness(db)).id; actor = { id: (await makeUser(db, b, 'boss', 'right-pass-1', 'ADMIN')).id, businessId: b, role: 'ADMIN' }; });
afterAll(() => db.$disconnect());
const gstin = (state: string) => [...'0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map((k) => `${state}ABCDE1234F1Z${k}`).find((g) => !gstinProblem(g))!;
const input = (o = {}) => expenseSchema.parse({ clientRequestId: uuid(), date: ymd(), category: 'Rent', amount: '118', gst: '', gstin: '', mode: 'CASH', accountId: null, note: '', ...o });
const acc = async (code: string) => { const x = await db.ledgerEntry.aggregate({ where: { account: { businessId: b, code } }, _sum: { debit: true, credit: true } }); return paiseOf(x._sum.debit) - paiseOf(x._sum.credit); };

it('first use creates the usual categories, also in parallel; a new name is added once', async () => {
  await Promise.all([1, 2, 3].map(() => expenseCategories(db, b))); expect(await expenseCategories(db, b)).toEqual(['Electricity', 'Other', 'Rent', 'Salary', 'Transport']);
  await Promise.all([1, 2, 3].map(() => createExpense(db, actor, input({ category: 'Tea' })))); await createExpense(db, actor, input({ category: 'tea' }));
  expect(await db.expenseCategory.count()).toBe(6); expect((await listExpenses(db, b, { category: 'Tea', page: 1 })).count).toBe(4);
});
it('only a registered shop claims the GST: CGST + SGST, or IGST from another state', async () => {
  await createExpense(db, actor, input({ gst: '18' })); expect([await acc('EXPENSES'), await acc('GST_IN_CGST'), await acc('CASH')]).toEqual([11_800, 0, -11_800]);
  await db.business.update({ where: { id: b }, data: { gstRegistered: true } });
  await createExpense(db, actor, input({ gst: '18.01', gstin: gstin('24').toLowerCase() })); expect([await acc('EXPENSES'), await acc('GST_IN_CGST'), await acc('GST_IN_SGST')]).toEqual([21_799, 901, 900]);
  await createExpense(db, actor, input({ gst: '18', gstin: gstin('27'), mode: 'UPI' })); expect([await acc('GST_IN_IGST'), await acc('BANK_1')]).toEqual([1800, -11_800]);
  expect(await listExpenses(db, b, { page: 1 })).toMatchObject({ count: 3, amount: 31_799, gst: 3601 }); expect(await reconcile(db, b)).toEqual([]);
});
it('wrong input saves nothing', async () => {
  await db.business.update({ where: { id: b }, data: { gstRegistered: true } });
  for (const o of [{ gst: '118' }, { gst: '18' }, { gst: '18', gstin: '24ABCDE1234F1Z0'.replace(/0$/, gstin('24').endsWith('0') ? '1' : '0') }, { date: addDays(ymd(), 1) }, { mode: 'UPI', accountId: uuid(), category: 'New' }]) await expect(createExpense(db, actor, input(o))).rejects.toMatchObject({ code: 'VALIDATION' });
  expect([await db.expense.count(), await db.journal.count(), await db.expenseCategory.count()]).toEqual([0, 0, 0]); expect(expenseSchema.safeParse({ ...input(), amount: '0' }).success).toBe(false);
});
it('double click saves once; cancel is once, on the original date; other shops see nothing (T29)', async () => {
  const day = addDays(ymd(), -45), v = input({ date: day }), r = await Promise.all([1, 2, 3].map(() => createExpense(db, actor, v))), id = r[0]!.id; expect(new Set(r.map((x) => x.id)).size).toBe(1);
  const other = { ...actor, businessId: (await makeBusiness(db)).id }; await expect(cancelExpense(db, other, { id, reason: 'not mine' })).rejects.toMatchObject({ code: 'ALREADY_CANCELLED' }); expect((await listExpenses(db, other.businessId, { page: 1 })).count).toBe(0);
  const c = await Promise.allSettled([1, 2].map(() => cancelExpense(db, actor, { id, reason: 'mistake' }))); expect(c.filter((x) => x.status === 'fulfilled').length).toBe(1);
  expect((await db.journal.findMany()).map((j) => ymd(j.date))).toEqual([day, day]); expect([await acc('EXPENSES'), await acc('CASH')]).toEqual([0, 0]); expect((await listExpenses(db, b, { page: 1 })).amount).toBe(0); expect(can({ role: 'STAFF' }, 'expense.manage')).toBe(false);
});
