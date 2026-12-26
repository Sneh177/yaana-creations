'use server';
import { z } from 'zod';
import { runAction } from '@/server/action';
import { cancelPayment as cancel, cancelSchema, makePayment, partyDues, paymentSchema, receivePayment } from '@/server/services/payments';
import { zId } from '@/server/services/core';

export async function saveReceived(input: z.input<typeof paymentSchema>) {
  return runAction('payment.receive', paymentSchema, input, ({ db, user }, v) => receivePayment(db, user, v));
}
export async function savePaid(input: z.input<typeof paymentSchema>) {
  return runAction('payment.pay', paymentSchema, input, ({ db, user }, v) => makePayment(db, user, v));
}
export async function cancelPayment(input: z.input<typeof cancelSchema>) {
  return runAction('payment.pay', cancelSchema, input, ({ db, user }, v) => cancel(db, user, v));
}
/** Staff may ask about customers only; the service refuses suppliers. */
export async function loadDues(input: { kind: 'CUSTOMER' | 'SUPPLIER'; partyId: string }) {
  return runAction('payment.receive', z.object({ kind: z.enum(['CUSTOMER', 'SUPPLIER']), partyId: zId }), input, ({ db, user }, v) => partyDues(db, user, v.kind, v.partyId));
}
