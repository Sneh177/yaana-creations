'use server';
import type { z } from 'zod';
import { runAction } from '@/server/action';
import { cancelPurchase as cancel, cancelPurchaseSchema, createPurchase as create, createPurchaseReturn as giveBack, purchaseReturnSchema, purchaseSchema } from '@/server/services/purchases';

export async function savePurchase(input: z.input<typeof purchaseSchema>) {
  return runAction('purchase.manage', purchaseSchema, input, ({ db, user }, v) => create(db, user, v));
}
export async function cancelPurchase(input: z.input<typeof cancelPurchaseSchema>) {
  return runAction('purchase.manage', cancelPurchaseSchema, input, ({ db, user }, v) => cancel(db, user, v));
}
export async function returnPurchase(input: z.input<typeof purchaseReturnSchema>) {
  return runAction('purchase.manage', purchaseReturnSchema, input, ({ db, user }, v) => giveBack(db, user, v));
}
