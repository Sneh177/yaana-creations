'use server';
import type { z } from 'zod';
import { runAction } from '@/server/action';
import { cancelExpense as cancel, createExpense, expenseSchema } from '@/server/services/expenses';
import { cancelSchema } from '@/server/services/payments';

export async function saveExpense(input: z.input<typeof expenseSchema>) {
  return runAction('expense.manage', expenseSchema, input, ({ db, user }, v) => createExpense(db, user, v));
}
export async function cancelExpense(input: z.input<typeof cancelSchema>) {
  return runAction('expense.manage', cancelSchema, input, ({ db, user }, v) => cancel(db, user, v));
}
