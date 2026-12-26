// Sales return = credit note (RET-01…04, PRICING_ANALYTICS_PLAN §3 "Returns"): original price, GST and cost of each line.
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Db, Tx } from '@/server/db';
import { AppError } from '@/server/errors';
import { calcReturnLine } from '@/lib/gst';
import { cost4Of, dbMoney, dbQty, milliOf, paiseOf, qty as showQty } from '@/lib/money';
import { giveBack, lockInvoice } from './billing';
import { audit, idempotent, inTx, zId, zMode, zQty, zReason, type Actor, printInfo } from './core';
import { postJournal } from './ledger';
import { nextDocNumber } from './numbering';
import { moveStocks, soldFromStock, stockDiffPostings } from './stock';

export const zSalesReturn = z.object({
  clientRequestId: zId, invoiceId: zId, reason: zReason,
  refund: z.union([zMode, z.literal('CREDIT')]), // used only for money the customer has paid beyond what is left on the bill
  lines: z.array(z.object({ invoiceLineId: zId, qty: zQty })).min(1, 'Choose what is coming back').max(300),
});
export type SalesReturnInput = z.infer<typeof zSalesReturn>;
export interface SavedReturn { id: string; number: string; total: number; refunded: number }

async function saved(db: Db | Tx, businessId: string, clientRequestId: string): Promise<SavedReturn | null> {
  const r = await db.salesReturn.findUnique({ where: { businessId_clientRequestId: { businessId, clientRequestId } }, select: { id: true, number: true, total: true, refundedAmount: true } });
  return r && { id: r.id, number: r.number, total: paiseOf(r.total), refunded: paiseOf(r.refundedAmount) };
}

export function createSalesReturn(db: Db, actor: Actor, input: SalesReturnInput): Promise<SavedReturn> {
  const businessId = actor.businessId;
  return idempotent(() => saved(db, businessId, input.clientRequestId), () => inTx(db, async (tx) => {
    const { invoice: inv, products } = await lockInvoice(tx, businessId, input.invoiceId);
    const twin = await saved(tx, businessId, input.clientRequestId); // a double click waited for the lock above
    if (twin) return twin;
    if (inv.status === 'CANCELLED') throw new AppError('ALREADY_CANCELLED', `Bill ${inv.number} is cancelled. There is nothing to return.`);

    const back = new Map<string, number>();
    for (const l of input.lines) back.set(l.invoiceLineId, (back.get(l.invoiceLineId) ?? 0) + l.qty);
    if ([...back.keys()].some((id) => !inv.lines.some((l) => l.id === id))) throw new AppError('NOT_FOUND', 'An item is not on this bill. Reload and try again.');
    const lines = inv.lines.filter((l) => back.has(l.id)).map((l) => {
      const qty = back.get(l.id)!, sold = milliOf(l.qty), returnedQty = milliOf(l.returnedQty);
      if (returnedQty + qty > sold) throw new AppError('RETURN_QTY_EXCEEDED', `Only ${showQty(sold - returnedQty)} ${l.unit} of ${l.name} can still be returned.`, undefined, { invoiceLineId: l.id });
      return { id: randomUUID(), line: l, qty, ...calcReturnLine({ qty: sold, returnedQty, taxable: paiseOf(l.taxableValue), cgst: paiseOf(l.cgst), sgst: paiseOf(l.sgst), igst: paiseOf(l.igst), costTotal: paiseOf(l.costTotal) }, qty) };
    });
    const sum = (k: 'taxable' | 'cgst' | 'sgst' | 'igst' | 'lineTotal' | 'costTotal') => lines.reduce((a, l) => a + l[k], 0);
    // The last return credits exactly what is left of the bill, round-off included (T32); no return ever credits more than that.
    const left = paiseOf(inv.grandTotal) - paiseOf(inv.amountReturned), value = sum('lineTotal');
    const everything = inv.lines.every((l) => milliOf(l.returnedQty) + (back.get(l.id) ?? 0) === milliOf(l.qty));
    const total = everything ? left : Math.min(value, left), roundOff = total - value;
    const overpaid = Math.max(0, paiseOf(inv.amountPaid) + total - left), refunded = input.refund === 'CREDIT' ? 0 : overpaid;

    const date = new Date(), id = randomUUID();
    const sales = new Map((await tx.stockMovement.findMany({ where: { sourceKey: { in: lines.map((l) => `SALE:${l.line.id}`) } }, select: { sourceKey: true, qtyAfter: true } })).map((m) => [m.sourceKey, milliOf(m.qtyAfter)]));
    const { diff, opening } = await moveStocks(tx, businessId, lines.map((l) => {
      const fromStock = soldFromStock(sales.get(`SALE:${l.line.id}`) ?? 0, milliOf(l.line.qty), milliOf(l.line.returnedQty), l.qty);
      return [products.get(l.line.productId)!, { type: 'SALE_RETURN', date, sourceKey: `SRET:${l.id}`, qty: l.qty, cost4: cost4Of(l.line.unitCost), value: l.costTotal, fromStock }];
    }));
    const no = await nextDocNumber(tx, businessId, 'CREDIT_NOTE', date);
    await tx.salesReturn.create({ data: {
      id, businessId, invoiceId: inv.id, fyCode: no.fyCode, seq: no.seq, number: no.number, date, reason: input.reason, taxableTotal: dbMoney(sum('taxable')), cgstTotal: dbMoney(sum('cgst')),
      sgstTotal: dbMoney(sum('sgst')), igstTotal: dbMoney(sum('igst')), roundOff: dbMoney(roundOff), total: dbMoney(total), costTotal: dbMoney(sum('costTotal')), refundedAmount: dbMoney(refunded),
      clientRequestId: input.clientRequestId, createdById: actor.id, printInfo: await printInfo(tx, businessId, inv.partyId),
    } });
    await tx.salesReturnLine.createMany({ data: lines.map((l) => ({
      id: l.id, salesReturnId: id, invoiceLineId: l.line.id, qty: dbQty(l.qty), taxableValue: dbMoney(l.taxable), cgst: dbMoney(l.cgst), sgst: dbMoney(l.sgst), igst: dbMoney(l.igst),
      lineTotal: dbMoney(l.lineTotal), unitCost: l.line.unitCost, costTotal: dbMoney(l.costTotal),
    })) });
    for (const l of lines) await tx.invoiceLine.update({ where: { id: l.line.id }, data: { returnedQty: { increment: dbQty(l.qty) } } });
    await tx.invoice.update({ where: { id: inv.id }, data: { amountReturned: { increment: dbMoney(total) } } });
    await postJournal(tx, { businessId, date, source: 'SALES_RETURN', sourceId: id, memo: no.number, entries: [
      { account: 'SALES_RETURN', amount: sum('taxable') }, { account: 'GST_OUT_CGST', amount: sum('cgst') }, { account: 'GST_OUT_SGST', amount: sum('sgst') }, { account: 'GST_OUT_IGST', amount: sum('igst') },
      { account: 'ROUND_OFF', amount: roundOff }, { account: 'AR', partyId: inv.partyId, amount: -total },
      { account: 'INVENTORY', amount: sum('costTotal') }, { account: 'COGS', amount: -sum('costTotal') }, ...stockDiffPostings(diff, opening),
    ] });
    await giveBack(tx, actor, { invoiceId: inv.id, partyId: inv.partyId, amount: overpaid, refund: input.refund, salesReturnId: id });
    await audit(tx, actor, 'return.create', 'SalesReturn', id, { after: { number: no.number, bill: inv.number, total: dbMoney(total), refund: input.refund, refunded: dbMoney(refunded), reason: input.reason } });
    return { id, number: no.number, total, refunded };
  }));
}
