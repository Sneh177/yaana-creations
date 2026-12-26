// The one way a Payment is created or cancelled. Used by checkout, purchases, refunds and the Payments screen.
import type { Tx } from '@/server/db';
import { AppError } from '@/server/errors';
import { dbMoney, paiseOf } from '@/lib/money';
import { audit, printInfo, type Actor, type Mode } from './core';
import { moneyAccountId, postJournal, reverseJournal } from './ledger';

export interface PaymentInput {
  direction: 'IN' | 'OUT'; side: 'CUSTOMER' | 'SUPPLIER'; // which balance it settles
  partyId: string | null; date: Date; amount: number; mode: Mode; accountId?: string | null; reference?: string | null;
  clientRequestId: string; invoiceId?: string; purchaseId?: string; salesReturnId?: string; purchaseReturnId?: string;
  /** Which bills it pays. Raises their amountPaid. Never more in total than the payment. */
  allocations?: { invoiceId?: string; purchaseId?: string; amount: number }[];
  /** A refund: takes the amount off this bill's amountPaid (raise amountReturned, or cancel the bill, first). */
  refundOf?: { invoiceId?: string; purchaseId?: string };
}

export async function postPayment(tx: Tx, actor: Actor, p: PaymentInput) {
  if (p.amount <= 0) throw new AppError('VALIDATION', 'Enter an amount above zero.');
  const allocations = (p.allocations ?? []).filter((a) => a.amount > 0);
  if (allocations.reduce((s, a) => s + a.amount, 0) > p.amount) throw new AppError('VALIDATION', 'More is applied to bills than was paid.');
  const accountId = await moneyAccountId(tx, actor.businessId, p.mode, p.accountId);
  const pay = await tx.payment.create({ data: {
    businessId: actor.businessId, direction: p.direction, partyId: p.partyId, date: p.date, amount: dbMoney(p.amount), mode: p.mode, accountId,
    reference: p.reference || null, invoiceId: p.invoiceId ?? null, purchaseId: p.purchaseId ?? null, salesReturnId: p.salesReturnId ?? null,
    purchaseReturnId: p.purchaseReturnId ?? null, clientRequestId: p.clientRequestId, createdById: actor.id,
    // a bill or return keeps its own copy of these details; the receipt uses that one
    ...(!p.invoiceId && !p.salesReturnId && !p.purchaseReturnId && { printInfo: await printInfo(tx, actor.businessId, p.partyId) }),
  } });
  if (allocations.length) await tx.paymentAllocation.createMany({ data: allocations.map((a) => ({ paymentId: pay.id, invoiceId: a.invoiceId ?? null, purchaseId: a.purchaseId ?? null, amount: dbMoney(a.amount) })) });
  for (const a of allocations) await changePaid(tx, actor.businessId, a, a.amount);
  if (p.refundOf) await changePaid(tx, actor.businessId, p.refundOf, -p.amount);
  const money = p.direction === 'IN' ? p.amount : -p.amount;
  await postJournal(tx, { businessId: actor.businessId, date: p.date, source: 'PAYMENT', sourceId: pay.id, entries: [
    { accountId, amount: money }, { account: p.side === 'CUSTOMER' ? 'AR' : 'AP', partyId: p.partyId, amount: -money },
  ] });
  return pay;
}

/** Adds to (or takes from) a FINAL bill's amountPaid. The bill row is locked by the update; paying more than is due is refused. */
export async function changePaid(tx: Tx, businessId: string, a: { invoiceId?: string | null; purchaseId?: string | null }, by: number) {
  const n = a.invoiceId
    ? await tx.$executeRaw`UPDATE "Invoice" SET "amountPaid" = "amountPaid" + ${dbMoney(by)}::numeric, "updatedAt" = now() WHERE id = ${a.invoiceId}::uuid AND "businessId" = ${businessId}::uuid
        AND "amountPaid" + ${dbMoney(by)}::numeric >= 0 AND (${by < 0} OR (status = 'FINAL' AND "amountPaid" + "amountReturned" + ${dbMoney(by)}::numeric <= "grandTotal"))`
    : await tx.$executeRaw`UPDATE "Purchase" SET "amountPaid" = "amountPaid" + ${dbMoney(by)}::numeric WHERE id = ${a.purchaseId}::uuid AND "businessId" = ${businessId}::uuid
        AND "amountPaid" + ${dbMoney(by)}::numeric >= 0 AND (${by < 0} OR (status = 'FINAL' AND "amountPaid" + "amountReturned" + ${dbMoney(by)}::numeric <= "grandTotal"))`;
  if (n !== 1) throw new AppError('CONFLICT', 'A bill was paid or changed meanwhile. Reload and try again.');
}

/** Cancels a payment typed by mistake (Admin): reversed on its own date, and its bills become unpaid again.
 *  Payments made at checkout, at purchase entry or as a refund belong to their document and are cancelled with it, not here. */
export async function cancelPaymentTx(tx: Tx, actor: Actor, id: string, reason: string) {
  const n = await tx.payment.updateMany({
    where: { id, businessId: actor.businessId, status: 'FINAL', invoiceId: null, purchaseId: null, salesReturnId: null, purchaseReturnId: null },
    data: { status: 'CANCELLED', cancelledAt: new Date(), cancelReason: reason },
  });
  if (n.count !== 1) throw new AppError('ALREADY_CANCELLED', 'This payment is already cancelled, or belongs to a bill. Cancel or return the bill instead.');
  const allocations = await tx.paymentAllocation.findMany({ where: { paymentId: id } });
  for (const a of allocations) await changePaid(tx, actor.businessId, a, -paiseOf(a.amount));
  await reverseJournal(tx, actor.businessId, 'PAYMENT', id);
  await audit(tx, actor, 'payment.cancel', 'Payment', id, { after: { reason } });
}
