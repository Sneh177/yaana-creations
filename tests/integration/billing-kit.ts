// Small helpers for the billing and returns tests: products with stock, customers, one-line bills.
import { randomUUID as uuid } from 'node:crypto';
import type { Db } from '@/server/db';
import { finaliseInvoice, type InvoiceInput } from '@/server/services/billing';
import { inTx, type Actor } from '@/server/services/core';
import { postJournal, type AccountCode } from '@/server/services/ledger';
import { lockProducts, moveStock, stockDiffPostings } from '@/server/services/stock';
import { calcBill } from '@/lib/gst';
import { paiseOf } from '@/lib/money';

export { moneyAccounts, partyBalances, postJournal } from '@/server/services/ledger';
export { stockDiffPostings };
export interface TestProduct { id: string; price: number; gstRate: number }
type Extra = Partial<Omit<InvoiceInput, 'lines'>>;

export function kit(db: Db) {
  let me: Actor;
  const line = (p: TestProduct, qty = 1): InvoiceInput['lines'][number] => ({ productId: p.id, qty: qty * 1000, price: p.price, gstRate: p.gstRate });
  const api = {
    use: (a: Actor) => { me = a; }, actor: () => me, line,
    async product(o: { price: number; gst?: number; stock?: number; cost?: number; purchasePrice?: number; barcode?: string }): Promise<TestProduct> {
      const p = await db.product.create({ data: { businessId: me.businessId, name: `Item ${uuid().slice(0, 6)}`, salePrice: o.price, gstRate: o.gst ?? 0, purchasePrice: o.purchasePrice ?? 0, barcode: o.barcode } });
      if (o.stock) await inTx(db, async (tx) => {
        const x = (await lockProducts(tx, me.businessId, [p.id])).get(p.id)!, r = await moveStock(tx, me.businessId, x, { type: 'OPENING', date: new Date(), sourceKey: `OPEN:${p.id}`, qty: o.stock! * 1000, cost4: (o.cost ?? 0) * 10_000 });
        await postJournal(tx, { businessId: me.businessId, date: new Date(), source: 'OPENING_STOCK', sourceId: p.id, entries: [{ account: 'INVENTORY', amount: r.value }, { account: 'OPENING_EQUITY', amount: -r.value }, ...stockDiffPostings(r.diff)] });
      });
      return { id: p.id, price: Math.round(o.price * 100), gstRate: (o.gst ?? 0) * 100 };
    },
    customer: async (o: { name?: string; phone?: string; stateCode?: string; address?: string }) => (await db.party.create({ data: { businessId: me.businessId, kind: 'CUSTOMER', name: 'Asha', ...o } })).id,
    /** Paid in full with cash unless `payments` is given. */
    async bill(lines: InvoiceInput['lines'], o: Extra = {}) {
      const shop = await db.business.findUniqueOrThrow({ where: { id: me.businessId } }), isGst = (o.isGst ?? true) && shop.gstRegistered;
      const { grandTotal } = calcBill({ lines: lines.map((l) => ({ ...l, unitPrice: l.price })), billDiscount: o.billDiscount, roundOff: shop.roundOffEnabled, isGst, interState: false, pricesIncludeTax: shop.pricesIncludeTax });
      return finaliseInvoice(db, me, { clientRequestId: uuid(), isGst: true, payments: grandTotal ? [{ mode: 'CASH', amount: grandTotal }] : [], ...o, lines });
    },
    sell: (p: TestProduct, { qty = 1, ...o }: Extra & { qty?: number } = {}) => api.bill([line(p, qty)], o),
    /** Balance of a system account in paise, + = debit. */
    async account(code: AccountCode) { const s = await db.ledgerEntry.aggregate({ where: { account: { businessId: me.businessId, code } }, _sum: { debit: true, credit: true } }); return paiseOf(s._sum.debit) - paiseOf(s._sum.credit); },
  };
  return api;
}
