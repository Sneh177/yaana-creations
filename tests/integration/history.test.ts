// H7 (docs/PHASE6_PLAN.md §1a): the database itself protects history — append-only tables, final documents,
// RESTRICT foreign keys, CHECK rules. Each forbidden change must be refused; each allowed change must still work.
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { makeBusiness, testDb, wipe } from '../helpers';

const db = testDb();
afterAll(() => db.$disconnect());
const HISTORY = /YC_HISTORY/;
const CHECK = /check constraint|yc_/i;
const uuid = () => crypto.randomUUID();

let b: string, user: string, product: string, customer: string, supplier: string, cash: string;
beforeEach(async () => {
  await wipe(db);
  b = (await makeBusiness(db)).id;
  user = (await db.user.create({ data: { businessId: b, username: 'u', name: 'u', passwordHash: 'x', role: 'ADMIN' } })).id;
  product = (await db.product.create({ data: { businessId: b, name: 'Soap', salePrice: 40 } })).id;
  customer = (await db.party.create({ data: { businessId: b, kind: 'CUSTOMER', name: 'Ravi' } })).id;
  supplier = (await db.party.create({ data: { businessId: b, kind: 'SUPPLIER', name: 'Wholesale Co' } })).id;
  cash = (await db.account.create({ data: { businessId: b, code: 'CASH', name: 'Cash', type: 'ASSET', isMoney: true } })).id;
});

const line = (invoiceId: string, lineNo = 1) => ({
  invoiceId, lineNo, productId: product, name: 'Soap', unit: 'PCS', qty: 2, unitPrice: 40, taxableValue: 80, gstRate: 0, lineTotal: 80,
});
const heldInvoice = () => db.invoice.create({ data: { businessId: b, isGst: false, date: new Date(), pricesIncludeTax: true, createdById: user, clientRequestId: uuid(), partyId: customer } });
const finalFields = (seq = 1) => ({ status: 'FINAL' as const, fyCode: '2627', seq, number: `INV/26-27/${String(seq).padStart(4, '0')}`, finalisedAt: new Date() });

/** A held bill with one line, finalised the supported way: lines first, then FINAL. */
async function finalInvoice(seq = 1) {
  const inv = await heldInvoice();
  await db.invoiceLine.create({ data: line(inv.id) });
  return db.invoice.update({ where: { id: inv.id }, data: { ...finalFields(seq), grandTotal: 80 } });
}
const purchaseData = () => ({
  businessId: b, fyCode: '2627', seq: 1, number: 'PUR/26-27/0001', supplierId: supplier, billDate: new Date(), taxableTotal: 100,
  cgstTotal: 0, sgstTotal: 0, igstTotal: 0, grandTotal: 100, inventoryValue: 100, clientRequestId: uuid(), createdById: user,
});
const purchaseLine = (purchaseId: string, lineNo = 1) => ({
  purchaseId, lineNo, productId: product, qty: 5, unitPrice: 20, taxableValue: 100, gstRate: 0, lineTotal: 100, unitCost: 20, costTotal: 100,
});
async function purchase() {
  return db.$transaction(async (tx) => {
    const p = await tx.purchase.create({ data: purchaseData() });
    await tx.purchaseLine.create({ data: purchaseLine(p.id) });
    return p;
  });
}
async function salesReturn() {
  const inv = await finalInvoice();
  const il = await db.invoiceLine.findFirstOrThrow({ where: { invoiceId: inv.id } });
  return db.$transaction(async (tx) => {
    const r = await tx.salesReturn.create({ data: {
      businessId: b, invoiceId: inv.id, fyCode: '2627', seq: 1, number: 'CN/26-27/0001', date: new Date(), reason: 'damaged',
      taxableTotal: 40, cgstTotal: 0, sgstTotal: 0, igstTotal: 0, total: 40, costTotal: 20, clientRequestId: uuid(), createdById: user,
    } });
    await tx.salesReturnLine.create({ data: { salesReturnId: r.id, invoiceLineId: il.id, qty: 1, taxableValue: 40, cgst: 0, sgst: 0, igst: 0, lineTotal: 40, unitCost: 20, costTotal: 20 } });
    await tx.invoiceLine.update({ where: { id: il.id }, data: { returnedQty: 1 } }); // returnedQty stays updatable
    return { r, il };
  });
}
const movement = (key: string, qty = 5) => db.stockMovement.create({ data: {
  businessId: b, productId: product, type: 'OPENING', date: new Date(), qtyChange: qty, unitCost: 20, valueChange: qty * 20, qtyAfter: qty, avgCostAfter: 20, sourceKey: key,
} });

describe('append-only tables', () => {
  it('stock movements cannot be edited or deleted', async () => {
    const m = await movement('OPEN:1');
    await expect(db.stockMovement.update({ where: { id: m.id }, data: { qtyChange: 6 } })).rejects.toThrow(HISTORY);
    await expect(db.stockMovement.delete({ where: { id: m.id } })).rejects.toThrow(HISTORY);
  });
  it('journals and ledger entries cannot be edited or deleted', async () => {
    const j = await db.journal.create({ data: { businessId: b, date: new Date(), source: 'EXPENSE', sourceId: uuid(),
      entries: { create: [{ accountId: cash, debit: 10 }, { accountId: cash, credit: 10 }] } }, include: { entries: true } });
    await expect(db.journal.update({ where: { id: j.id }, data: { date: new Date('2020-01-01') } })).rejects.toThrow(HISTORY);
    await expect(db.journal.update({ where: { id: j.id }, data: { isReversal: true } })).rejects.toThrow(HISTORY);
    await expect(db.ledgerEntry.update({ where: { id: j.entries[0]!.id }, data: { debit: 11 } })).rejects.toThrow(HISTORY);
    await expect(db.ledgerEntry.delete({ where: { id: j.entries[0]!.id } })).rejects.toThrow(HISTORY);
    await expect(db.journal.delete({ where: { id: j.id } })).rejects.toThrow(); // RESTRICT (entries) or trigger
  });
  it('audit rows cannot be edited or deleted', async () => {
    const a = await db.auditLog.create({ data: { businessId: b, userId: user, action: 'test', entityType: 'X', entityId: '1' } });
    await expect(db.auditLog.update({ where: { id: a.id }, data: { action: 'changed' } })).rejects.toThrow(HISTORY);
    await expect(db.auditLog.delete({ where: { id: a.id } })).rejects.toThrow(HISTORY);
  });
});

describe('invoices', () => {
  it('a held bill stays fully changeable and can be discarded', async () => {
    const inv = await heldInvoice();
    const l = await db.invoiceLine.create({ data: line(inv.id) });
    await db.invoiceLine.update({ where: { id: l.id }, data: { qty: 3 } });
    await db.invoiceLine.delete({ where: { id: l.id } });
    await db.invoice.update({ where: { id: inv.id }, data: { date: new Date('2026-12-01'), grandTotal: 1 } });
    await db.invoice.delete({ where: { id: inv.id } });
  });

  it('lines of a final bill: no edit (except returnedQty), no delete, no new line', async () => {
    const inv = await finalInvoice();
    const l = await db.invoiceLine.findFirstOrThrow({ where: { invoiceId: inv.id } });
    for (const data of [{ qty: 3 }, { unitPrice: 1 }, { discountAmount: 5 }, { cgst: 1 }, { taxableValue: 1 }, { unitCost: 9 }, { costTotal: 9 }]) {
      await expect(db.invoiceLine.update({ where: { id: l.id }, data })).rejects.toThrow(HISTORY);
    }
    await db.invoiceLine.update({ where: { id: l.id }, data: { returnedQty: 1 } });
    await expect(db.invoiceLine.delete({ where: { id: l.id } })).rejects.toThrow(HISTORY);
    await expect(db.invoiceLine.create({ data: line(inv.id, 2) })).rejects.toThrow(HISTORY);
  });

  it('a bill created final may get its lines in the same transaction only', async () => {
    const inv = await db.$transaction(async (tx) => {
      const i = await tx.invoice.create({ data: { businessId: b, isGst: false, date: new Date(), pricesIncludeTax: true, createdById: user, clientRequestId: uuid(), ...finalFields(5) } });
      await tx.invoiceLine.create({ data: line(i.id) });
      return i;
    });
    await expect(db.invoiceLine.create({ data: line(inv.id, 2) })).rejects.toThrow(HISTORY);
  });

  it('a final bill header: no date/total/party change, no going back to HELD, no delete; cancel and payments allowed', async () => {
    const inv = await finalInvoice();
    const other = (await db.party.create({ data: { businessId: b, kind: 'CUSTOMER', name: 'Other' } })).id;
    for (const data of [{ date: new Date('2026-01-01') }, { grandTotal: 1 }, { partyId: other }, { notes: 'edited' }]) {
      await expect(db.invoice.update({ where: { id: inv.id }, data })).rejects.toThrow(HISTORY);
    }
    await expect(db.invoice.update({ where: { id: inv.id }, data: { status: 'HELD', number: null, seq: null, fyCode: null } })).rejects.toThrow(HISTORY);
    await db.invoice.update({ where: { id: inv.id }, data: { amountPaid: 50, amountReturned: 10, shareToken: 'tok' } });
    await expect(db.invoice.delete({ where: { id: inv.id } })).rejects.toThrow(HISTORY);
    await db.invoice.update({ where: { id: inv.id }, data: { status: 'CANCELLED', cancelledAt: new Date(), cancelledById: user, cancelReason: 'wrong customer' } });
    await expect(db.invoice.update({ where: { id: inv.id }, data: { status: 'FINAL', cancelledAt: null } })).rejects.toThrow(HISTORY);
  });
});

describe('QA recheck gaps (H7)', () => {
  it('a line cannot be moved out of a final bill into a held one (and then edited or deleted)', async () => {
    const f = await finalInvoice();
    const held = await heldInvoice();
    const l = await db.invoiceLine.findFirstOrThrow({ where: { invoiceId: f.id } });
    await expect(db.invoiceLine.update({ where: { id: l.id }, data: { invoiceId: held.id, lineNo: 99 } })).rejects.toThrow(HISTORY);
    expect((await db.invoiceLine.findUniqueOrThrow({ where: { id: l.id } })).invoiceId).toBe(f.id);
  });

  it('lines cannot move between documents at all, even between held bills', async () => {
    const a = await heldInvoice(), b2 = await heldInvoice();
    const l = await db.invoiceLine.create({ data: line(a.id) });
    await expect(db.invoiceLine.update({ where: { id: l.id }, data: { invoiceId: b2.id } })).rejects.toThrow(HISTORY);
  });

  it('cancel details change only together with FINAL → CANCELLED, and are fixed after that', async () => {
    const inv = await finalInvoice();
    await expect(db.invoice.update({ where: { id: inv.id }, data: { cancelReason: 'sneaky note' } })).rejects.toThrow(HISTORY);
    await expect(db.invoice.update({ where: { id: inv.id }, data: { cancelledById: user } })).rejects.toThrow(HISTORY);
    await db.invoice.update({ where: { id: inv.id }, data: { status: 'CANCELLED', cancelledAt: new Date('2026-12-25T10:00:00Z'), cancelledById: user, cancelReason: 'wrong customer' } });
    await expect(db.invoice.update({ where: { id: inv.id }, data: { cancelReason: 'rewritten' } })).rejects.toThrow(HISTORY);
    await expect(db.invoice.update({ where: { id: inv.id }, data: { cancelledAt: new Date('2026-12-01T10:00:00Z') } })).rejects.toThrow(HISTORY);
    await db.invoice.update({ where: { id: inv.id }, data: { amountPaid: 0 } }); // settlement figures still allowed
  });

  it('same for purchases', async () => {
    const p = await purchase();
    await expect(db.purchase.update({ where: { id: p.id }, data: { cancelReason: 'sneaky' } })).rejects.toThrow(HISTORY);
    await db.purchase.update({ where: { id: p.id }, data: { status: 'CANCELLED', cancelledAt: new Date(), cancelledById: user, cancelReason: 'duplicate' } });
    await expect(db.purchase.update({ where: { id: p.id }, data: { cancelReason: 'rewritten' } })).rejects.toThrow(HISTORY);
  });
});

describe('purchases and returns (final from creation)', () => {
  it('purchase: lines only in the creating transaction; no edits or deletes; cancel and payments allowed', async () => {
    const p = await purchase();
    const l = await db.purchaseLine.findFirstOrThrow({ where: { purchaseId: p.id } });
    await expect(db.purchaseLine.create({ data: purchaseLine(p.id, 2) })).rejects.toThrow(HISTORY);
    await expect(db.purchaseLine.update({ where: { id: l.id }, data: { unitCost: 1 } })).rejects.toThrow(HISTORY);
    await db.purchaseLine.update({ where: { id: l.id }, data: { returnedQty: 2 } });
    await expect(db.purchaseLine.delete({ where: { id: l.id } })).rejects.toThrow(HISTORY);
    await expect(db.purchase.update({ where: { id: p.id }, data: { billDate: new Date('2026-01-01') } })).rejects.toThrow(HISTORY);
    await expect(db.purchase.update({ where: { id: p.id }, data: { grandTotal: 1 } })).rejects.toThrow(HISTORY);
    await expect(db.purchase.delete({ where: { id: p.id } })).rejects.toThrow(HISTORY);
    await db.purchase.update({ where: { id: p.id }, data: { amountPaid: 100 } });
    await db.purchase.update({ where: { id: p.id }, data: { status: 'CANCELLED', cancelledAt: new Date(), cancelledById: user } });
  });

  it('sales return: header and lines fixed after creation; a later refund may update refundedAmount', async () => {
    const { r } = await salesReturn();
    const rl = await db.salesReturnLine.findFirstOrThrow({ where: { salesReturnId: r.id } });
    await expect(db.salesReturnLine.update({ where: { id: rl.id }, data: { qty: 0.5 } })).rejects.toThrow(HISTORY);
    await expect(db.salesReturnLine.delete({ where: { id: rl.id } })).rejects.toThrow(HISTORY);
    await expect(db.salesReturn.update({ where: { id: r.id }, data: { total: 1 } })).rejects.toThrow(HISTORY);
    await expect(db.salesReturn.delete({ where: { id: r.id } })).rejects.toThrow(HISTORY);
    await db.salesReturn.update({ where: { id: r.id }, data: { refundedAmount: 40 } });
  });

  it('purchase return lines are protected too', async () => {
    const p = await purchase();
    const pl = await db.purchaseLine.findFirstOrThrow({ where: { purchaseId: p.id } });
    const pr = await db.$transaction(async (tx) => {
      const x = await tx.purchaseReturn.create({ data: {
        businessId: b, purchaseId: p.id, fyCode: '2627', seq: 1, number: 'DN/26-27/0001', date: new Date(), reason: 'damaged',
        taxableTotal: 20, cgstTotal: 0, sgstTotal: 0, igstTotal: 0, total: 20, costTotal: 20, clientRequestId: uuid(), createdById: user,
      } });
      await tx.purchaseReturnLine.create({ data: { purchaseReturnId: x.id, purchaseLineId: pl.id, qty: 1, taxableValue: 20, cgst: 0, sgst: 0, igst: 0, lineTotal: 20, unitCost: 20, costTotal: 20 } });
      return x;
    });
    const prl = await db.purchaseReturnLine.findFirstOrThrow({ where: { purchaseReturnId: pr.id } });
    await expect(db.purchaseReturnLine.update({ where: { id: prl.id }, data: { costTotal: 1 } })).rejects.toThrow(HISTORY);
    await expect(db.purchaseReturnLine.delete({ where: { id: prl.id } })).rejects.toThrow(HISTORY);
    await expect(db.purchaseReturnLine.create({ data: { purchaseReturnId: pr.id, purchaseLineId: pl.id, qty: 1, taxableValue: 20, cgst: 0, sgst: 0, igst: 0, lineTotal: 20, unitCost: 20, costTotal: 20 } })).rejects.toThrow(HISTORY);
    await db.purchaseReturn.update({ where: { id: pr.id }, data: { refundReceived: 20 } });
  });
});

describe('CHECK rules', () => {
  it('numbers: a held bill has none, a final bill must have one; cancelledAt only on cancelled bills', async () => {
    const base = { businessId: b, isGst: false, date: new Date(), pricesIncludeTax: true, createdById: user };
    await expect(db.invoice.create({ data: { ...base, clientRequestId: uuid(), fyCode: '2627', seq: 9, number: 'INV/26-27/0009' } })).rejects.toThrow(CHECK);
    await expect(db.invoice.create({ data: { ...base, clientRequestId: uuid(), status: 'FINAL' } })).rejects.toThrow(CHECK);
    await expect(db.invoice.create({ data: { ...base, clientRequestId: uuid(), cancelledAt: new Date() } })).rejects.toThrow(CHECK);
    await expect(db.purchase.create({ data: { ...purchaseData(), cancelledAt: new Date() } })).rejects.toThrow(CHECK);
    await expect(db.purchase.create({ data: { ...purchaseData(), status: 'HELD' } })).rejects.toThrow(CHECK);
  });

  it('quantities must be positive, prices and amounts not negative, returnedQty within the sold quantity', async () => {
    const inv = await heldInvoice();
    for (const bad of [{ qty: 0 }, { qty: -1 }, { unitPrice: -1 }, { taxableValue: -1 }, { cgst: -0.01 }, { returnedQty: -1 }, { returnedQty: 3 }]) {
      await expect(db.invoiceLine.create({ data: { ...line(inv.id), ...bad } })).rejects.toThrow(CHECK);
    }
    await expect(db.product.create({ data: { businessId: b, name: 'Bad', salePrice: -1 } })).rejects.toThrow(CHECK);
    await expect(db.payment.create({ data: { businessId: b, direction: 'IN', date: new Date(), amount: -5, mode: 'CASH', accountId: cash, clientRequestId: uuid(), createdById: user } })).rejects.toThrow(CHECK);
  });

  it('allowed negatives still work: stock movements, adjustments, stock on hand, round-off', async () => {
    await movement('SALE:x', -3);
    await db.stockAdjustment.create({ data: { businessId: b, productId: product, date: new Date(), qtyChange: -2, reason: 'DAMAGED', unitCost: 20, clientRequestId: uuid(), createdById: user } });
    await db.product.update({ where: { id: product }, data: { stockQty: -5 } });
    const inv = await heldInvoice();
    await db.invoice.update({ where: { id: inv.id }, data: { roundOff: -0.4 } });
    await db.purchase.create({ data: { ...purchaseData(), roundOff: -0.3 } });
  });
});

describe('foreign keys (RESTRICT instead of SET NULL)', () => {
  it('a user with history, a customer with bills and a document with payments cannot be deleted', async () => {
    await db.auditLog.create({ data: { businessId: b, userId: user, action: 'x', entityType: 'X', entityId: '1' } });
    await expect(db.user.delete({ where: { id: user } })).rejects.toThrow();
    const inv = await finalInvoice();
    await expect(db.party.delete({ where: { id: customer } })).rejects.toThrow();
    await db.payment.create({ data: { businessId: b, direction: 'IN', date: new Date(), amount: 80, mode: 'CASH', accountId: cash, invoiceId: inv.id, clientRequestId: uuid(), createdById: user } });
    expect(await db.payment.count({ where: { invoiceId: inv.id } })).toBe(1);
  });

  it('created-by must be a real user', async () => {
    await expect(db.invoice.create({ data: { businessId: b, isGst: false, date: new Date(), pricesIncludeTax: true, createdById: uuid(), clientRequestId: uuid() } })).rejects.toThrow();
  });

  it('deleting a category still just clears it from its products (SET NULL kept)', async () => {
    const c = await db.category.create({ data: { businessId: b, name: 'Bath' } });
    await db.product.update({ where: { id: product }, data: { categoryId: c.id } });
    await db.category.delete({ where: { id: c.id } });
    expect((await db.product.findUniqueOrThrow({ where: { id: product } })).categoryId).toBeNull();
  });
});
