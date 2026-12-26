// EXAMPLE DATA for showing the app: 5 products with pictures and a few weeks of small bills, made through the app's own services
// so that stock, money and profit all agree. Local only, and only into a shop without products. Run: npm run db:seed, then npm run db:demo
// No phone numbers and no UPI ID on purpose: an invented one could belong to a real person.
import { randomUUID as id } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client.ts';
import { finaliseInvoice, zInvoice } from '../src/server/services/billing.ts';
import { reconcile } from '../src/server/services/catalog.ts';
import { createExpense, expenseSchema } from '../src/server/services/expenses.ts';
import { partySchema, saveParty } from '../src/server/services/parties.ts';
import { saveProductImage } from '../src/server/services/product-image.ts';
import { createProduct, issueBarcode } from '../src/server/services/products.ts';
import { createPurchase, purchaseSchema } from '../src/server/services/purchases.ts';
import { listAccounts, setOpeningBalance } from '../src/server/services/settings.ts';
import { addDays, ymd } from '../src/lib/dates.ts';

const url = new URL(process.env.DATABASE_URL ?? 'http://missing');
if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) throw new Error('Refusing: example data is only for a database on this computer.');
const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: url.href }) });
const { id: userId, businessId, role } = await db.user.findUniqueOrThrow({ where: { username: 'admin' } });
if (await db.product.findFirst({ where: { businessId } })) throw new Error('Refusing: this shop already has products.');
const actor = { id: userId, businessId, role }, day = (back) => addDays(ymd(), -back);

const products = [];
for (const [picture, name, category, purchase, price, mrp, stock] of [
  ['mens-shirt', 'Men’s Cotton Shirt', 'Men', '420', '799', '999', '30'],
  ['jeans', 'Men’s Denim Jeans', 'Men', '650', '1199', '1499', '20'],
  ['kurti', 'Women’s Printed Kurti', 'Women', '380', '749', '899', '35'],
  ['dupatta', 'Women’s Silk Dupatta', 'Women', '180', '349', '449', '25'],
  ['kids-tshirt', 'Kids’ Star T-Shirt', 'Kids', '140', '299', '349', '6'],
]) {
  const p = await createProduct(db, actor, { id: id(), active: true, raw: { name, size: '', colour: '', category, unit: 'PCS', barcode: await issueBarcode(db, businessId), sku: '', hsn: '', gst: '0', purchase, price, mrp, stock, low: '5' } });
  await saveProductImage(db, actor, p.id, new Uint8Array(readFileSync(new URL(`demo/${picture}.jpg`, import.meta.url))));
  products.push({ id: p.id, purchase, price });
}
const party = async (kind, name) => (await saveParty(db, actor, partySchema.parse({ kind, name, phone: '', gstin: '', stateCode: '24', address: '', openingBalance: '' }))).id;
const customers = [await party('CUSTOMER', 'Asha Patel'), await party('CUSTOMER', 'Ravi Shah'), await party('CUSTOMER', 'Meena Desai'), await party('CUSTOMER', 'Kiran Mehta')];
const suppliers = [await party('SUPPLIER', 'Surat Textiles'), await party('SUPPLIER', 'Ahmedabad Garments')];
const accounts = await listAccounts(db, businessId);
await setOpeningBalance(db, actor, { id: accounts.find((a) => a.code === 'CASH').id, amount: 500_000 });
await setOpeningBalance(db, actor, { id: accounts.find((a) => a.code !== 'CASH').id, amount: 2_500_000 });

for (const [back, supplier, no, lines, paid] of [[24, 0, 'ST-118', [[0, 10], [2, 12]], '5000'], [6, 1, 'AG-52', [[1, 6]], '3900']])
  await createPurchase(db, actor, purchaseSchema.parse({ clientRequestId: id(), supplierId: suppliers[supplier], supplierBillNo: no, billDate: day(back), gstNotClaimable: false, billTotal: '', confirmDuplicate: false,
    lines: lines.map(([p, n]) => ({ productId: products[p].id, qty: String(n), price: products[p].purchase, discount: '', gstRate: '0' })), payment: { mode: 'BANK', accountId: null, reference: '', amount: paid } }));
for (const [back, category, amount, mode] of [[20, 'Rent', '4000', 'BANK'], [9, 'Electricity', '850', 'UPI'], [0, 'Transport', '150', 'CASH']])
  await createExpense(db, actor, expenseSchema.parse({ clientRequestId: id(), date: day(back), category, amount, gst: '', gstin: '', note: '', mode, accountId: null }));

// [days ago, items [product, quantity], paid by, customer, rupees left unpaid]
for (const [back, items, mode, customer = null, due = 0] of [
  [28, [[2, 1]], 'CASH'], [26, [[0, 2], [4, 1]], 'UPI'], [23, [[3, 2]], 'CASH'], [21, [[1, 1], [0, 1]], 'UPI', 1], [18, [[2, 2]], 'UPI'], [15, [[4, 2], [3, 1]], 'CASH'],
  [12, [[2, 3], [3, 1]], 'UPI', 0], [9, [[0, 1]], 'CASH'], [7, [[1, 2]], 'UPI', 3], [5, [[2, 2], [4, 1]], 'CASH', 2, 500], [3, [[0, 2], [3, 1]], 'UPI'], [1, [[2, 1], [1, 1]], 'CASH'], [0, [[0, 1], [2, 1]], 'UPI'], [0, [[3, 1]], 'CASH'],
]) {
  const total = items.reduce((s, [p, n]) => s + Number(products[p].price) * n, 0);
  await finaliseInvoice(db, actor, zInvoice.parse({ clientRequestId: id(), date: day(back), isGst: false, partyId: customer === null ? null : customers[customer], billDiscount: null,
    lines: items.map(([p, n]) => ({ productId: products[p].id, qty: String(n), price: products[p].price, gstRate: 0, discount: null })), payments: [{ mode, amount: String(total - due) }] }));
}
const wrong = await reconcile(db, businessId);
if (wrong.length) throw new Error(`The figures do not agree: ${wrong.join('; ')}`);
console.log(`Added ${products.length} products, ${customers.length} customers, ${suppliers.length} suppliers and 14 bills. Stock and accounts agree.`);
await db.$disconnect();
