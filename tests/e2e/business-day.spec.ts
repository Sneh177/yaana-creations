// One full day in a clothing shop, clicked through the screens like the owner and a cashier would. The day runs in a shop of its own (a new business
// in the browser-test database), so every figure at the end is exact and nobody else's settings change. GST is included in the prices.
import { randomBytes } from 'node:crypto';
import { test, type Page } from '@playwright/test';
import type { PrismaClient } from '../../src/generated/prisma/client';
import { gstinProblem } from '../../src/lib/gst';
import { hashPassword } from '../../src/server/auth/password';
import { picture, readQr } from './decode';
import { connect, dialog, expect, items, newCode, scan, scanner, search, signIn } from './kit';

const RUN = Date.now().toString(36), password = randomBytes(12).toString('base64url'), owner = `owner-${RUN}`, cashier = `cashier-${RUN}`;
const GSTIN = [...'0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map((c) => `24ABCDE1234F1Z${c}`).find((g) => !gstinProblem(g))!;
const KURTA = 'Cotton Kurta, blue, M', SAREE = 'સિલ્ક સાડી (Silk Saree)', BELT = 'Leather Belt', sareeCode = newCode(), beltCode = newCode(), GROUP = 'https://chat.whatsapp.com/DayTest123';
let db: PrismaClient, kurtaCode = '', shopId = '';
test.beforeAll(async () => {
  db = connect(); shopId = (await db.business.create({ data: { name: `Day Test ${RUN}`, stateCode: '24' } })).id;
  for (const [username, name, role] of [[owner, 'Meena Owner', 'ADMIN'], [cashier, 'Ravi Cashier', 'STAFF']] as const) await db.user.create({ data: { businessId: shopId, username, name, role, passwordHash: await hashPassword(password) } });
});
test.afterAll(async () => { await db.user.updateMany({ where: { businessId: shopId }, data: { active: false } }); await db.$disconnect(); }); // the records themselves can never be deleted

const payable = (page: Page) => page.getByTestId('payable');
const go = async (page: Page, path: string) => { await page.goto(path); await page.waitForLoadState('networkidle'); };
const stat = (page: Page, label: string) => page.locator('main').locator('p', { hasText: new RegExp(`^${label}$`) }).locator('xpath=following-sibling::p[1]');
const pay = (page: Page, how: string) => page.getByRole('group', { name: 'How the customer pays' }).getByRole('button', { name: how, exact: false }).click();
/** Presses F12 and answers what is expected to be asked. Returns the bill number on the screen. */
async function finish(page: Page, total: string, ask?: 'Money received' | 'Sell anyway') {
  await expect(payable(page)).toContainText(total); await page.keyboard.press('F12');
  if (ask) await page.getByRole('button', { name: ask }).click();
  await expect(page.getByText('Bill saved')).toBeVisible();
  const line = (await page.getByText(/^YC-\S+ · ₹/).innerText()).split(' · '); expect(line[1]).toBe(total); return line[0]!;
}
async function changePrice(page: Page, name: string, price: string) {
  const tab = await page.context().newPage(); await go(tab, `/products?q=${encodeURIComponent(name)}`);
  await tab.getByRole('button', { name: `Edit ${name}` }).click(); await tab.getByLabel('Selling price (₹)').fill(price); await tab.getByRole('button', { name: 'Save product' }).click();
  await expect(tab.getByText('show the old price')).toBeVisible(); await tab.close(); await page.bringToFront();
}

test('a full business day: from new shop settings to matching reports', async ({ page, browser }) => {
  test.setTimeout(900_000);
  const errors: string[] = []; page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await signIn(page, owner, password, '/settings');

  await test.step('Shop settings: GST, number prefix, UPI ID, opening cash', async () => {
    await page.getByLabel('The shop is registered for GST').check(); await page.getByLabel('GSTIN').fill(GSTIN); await expect(page.getByLabel('State')).toHaveValue('24');
    await page.getByRole('button', { name: 'Save', exact: true }).click(); await expect(page.getByText('Saved')).toBeVisible();
    await go(page, '/settings?tab=billing'); await expect(page.getByLabel('Selling prices include GST')).toBeChecked(); await expect(page.getByLabel('Selling prices include GST')).toBeEnabled();
    const bills = page.locator('form').filter({ hasText: 'Bills · next:' }); await bills.getByLabel('Prefix').fill('YC-'); await bills.getByRole('button', { name: 'Save' }).click(); await expect(bills).toContainText('next: YC-0001');
    await go(page, '/settings?tab=printing'); await page.getByLabel('UPI ID').fill('daytest@upi'); await page.getByRole('button', { name: 'Save', exact: true }).click(); await expect(page.getByText('Saved')).toBeVisible();
    await go(page, '/settings?tab=accounts'); await page.getByRole('row', { name: /^Cash/ }).getByRole('button', { name: 'Opening balance' }).click();
    await dialog(page).getByRole('textbox').first().fill('1000'); await dialog(page).getByRole('button', { name: /Save/ }).click(); await expect(page.getByRole('row', { name: /^Cash/ })).toContainText('₹1,000.00');
  });

  await test.step('Products: one by hand, two from a CSV file; opening stock needs a cost', async () => {
    await go(page, '/products'); await page.getByRole('button', { name: 'Add product' }).first().click(); const d = dialog(page);
    await d.getByLabel('Product name').fill(KURTA); await d.getByLabel('Selling price (₹)').fill('1050'); await d.getByLabel('Opening stock').fill('10'); await d.getByRole('button', { name: 'Generate' }).click();
    await expect(d.getByRole('img', { name: /^Barcode 2/ })).toBeVisible(); kurtaCode = await d.locator('#p-barcode').inputValue();
    await d.getByRole('button', { name: 'Save product' }).click(); await expect(d.getByText('Opening stock needs a cost')).toBeVisible(); await expect(d.getByLabel(/Purchase price/)).toBeFocused();
    await d.getByLabel(/Purchase price/).fill('400'); await expect(d.getByTestId('margin')).toContainText('₹600.00 (60.0%)'); await d.getByRole('button', { name: 'Save product' }).click(); await expect(page.getByRole('row', { name: KURTA })).toContainText('10 PCS');
    await page.getByRole('button', { name: 'Import' }).click();
    const csv = `Name,Unit,Barcode,GST %,Purchase price,Selling price,Opening stock,Low-stock level\n${SAREE},PCS,${sareeCode},5,1000,2100,5,1\n${BELT},PCS,${beltCode},18,100,236,,5\nNo cost,PCS,,5,,100,3,1\n`;
    await page.getByLabel('CSV file').setInputFiles({ name: 'p.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) }); await expect(dialog(page)).toContainText('1 row has a mistake'); await expect(dialog(page)).toContainText('Opening stock needs a cost');
    await page.getByRole('button', { name: 'Add 2 products' }).click(); await expect(page.getByText('2 products added')).toBeVisible();
  });

  await test.step("The supplier's bill, by scanning, partly paid; then its labels", async () => {
    await go(page, '/purchases/new'); await page.getByRole('button', { name: 'New supplier' }).click(); await dialog(page).getByLabel('Name').fill('Surat Textiles'); await dialog(page).getByRole('button', { name: 'Add supplier' }).click(); await expect(page.getByText('Surat Textiles')).toBeVisible();
    await search(page).click(); await scanner(page, kurtaCode); await scanner(page, kurtaCode); await expect(page.locator('#l0-qty')).toHaveValue('2'); await scanner(page, beltCode); await expect(page.locator('#l1-qty')).toHaveValue('1');
    await page.locator('#l0-qty').fill('10'); await page.locator('#l0-price').fill('500'); await page.locator('#l1-qty').fill('20'); await page.locator('#l1-price').fill('100');
    await page.getByLabel("Supplier's bill number").fill('ST-77'); await page.getByLabel("Total on the supplier's bill (₹)").fill('7610'); await page.getByLabel('Payment').selectOption('PART'); await page.getByLabel('Paid today (₹)').fill('2610');
    await page.getByRole('button', { name: 'Save purchase' }).click(); await expect(page).toHaveURL(/\/purchases\/[\w-]{36}$/); await expect(stat(page, 'Bill total')).toHaveText('₹7,610.00'); await expect(stat(page, 'Still to pay')).toHaveText('₹5,000.00');
    await page.getByRole('link', { name: 'Print labels for this purchase' }).click(); await expect(dialog(page).getByLabel(`Labels for ${KURTA}`)).toHaveValue('10'); await expect(dialog(page).getByRole('button', { name: 'Print 30 labels' })).toBeEnabled();
    const label = page.frameLocator('iframe').locator('.label').first(); await expect(label).toContainText('₹1,050.00');
  });

  const bill: Record<string, string> = {};
  await test.step('Bills: cash with change, UPI, UPI with a reference', async () => {
    await go(page, '/pos'); await scan(page, kurtaCode); await scan(page, beltCode); await page.getByLabel('Cash received (₹)').fill('1300'); bill.cash = await finish(page, '₹1,286.00'); expect(bill.cash).toBe('YC-0001'); await expect(page.getByTestId('change')).toHaveText('₹14.00');
    await scan(page, sareeCode); await pay(page, 'UPI'); await page.keyboard.press('F12'); const code = dialog(page).getByRole('img'); await expect(code).toBeVisible();
    const link = new URL(readQr(await picture(await code.screenshot())).text); expect([link.searchParams.get('pa'), link.searchParams.get('am'), link.searchParams.get('pn')]).toEqual(['daytest@upi', '2100.00', `Day Test ${RUN}`]);
    await page.getByRole('button', { name: 'Go back' }).click(); await expect(items(page)).toContainText(SAREE); await finish(page, '₹2,100.00', 'Money received');
    await scan(page, beltCode); await scan(page, beltCode); await pay(page, 'UPI'); await page.getByLabel('Reference').fill('4321'); bill.wrong = await finish(page, '₹472.00', 'Money received');
    await expect(search(page)).toBeFocused(); await scan(page, kurtaCode); await page.getByLabel('Cash received (₹)').fill('1000'); await page.keyboard.press('F12'); await expect(page.getByText('₹50.00 is missing').first()).toBeVisible(); await page.keyboard.press('Escape');
    await pay(page, 'UPI'); await finish(page, '₹1,050.00', 'Money received');
  });
  await test.step('Bills: credit, discounts, without GST, another state', async () => {
    await search(page).focus(); await scan(page, sareeCode); await page.keyboard.press('F4'); await page.locator('#c-name').fill('Asha Patel'); await page.locator('#c-phone').fill('98765 43210'); await page.getByRole('button', { name: 'Save and use' }).click(); await expect(page.getByRole('button', { name: 'Asha Patel' })).toBeVisible();
    await page.getByLabel('Cash received (₹)').fill('0'); await expect(page.getByText('Customer owes')).toBeVisible(); bill.credit = await finish(page, '₹2,100.00');
    await search(page).focus(); await scan(page, kurtaCode); await page.getByRole('button', { name: `Price and discount of ${KURTA}` }).click(); await page.locator('#d-value').fill('10'); await dialog(page).getByRole('button', { name: 'Save' }).click(); await expect(payable(page)).toContainText('₹945.00');
    await page.keyboard.press('F8'); await page.locator('#d-value').fill('45'); await page.getByLabel('Discount in').selectOption('AMOUNT'); await page.getByRole('button', { name: 'Use discount' }).click(); await finish(page, '₹900.00');
    await search(page).focus(); await scan(page, beltCode); await page.keyboard.press('F9'); await expect(page.getByRole('button', { name: 'Bill without GST' })).toBeVisible(); await expect(page.getByText('CGST')).toHaveCount(0); await finish(page, '₹236.00');
    await search(page).focus(); await scan(page, kurtaCode); await scan(page, kurtaCode); await page.keyboard.press('F4'); await page.locator('#c-name').fill(`શ્રીમતી લક્ષ્મીબેન રમેશચંદ્ર પટેલ, Mumbai Boutique`); await page.locator('#c-state').selectOption('27'); await page.getByRole('button', { name: 'Save and use' }).click();
    const row = page.locator('dl div').filter({ hasText: 'IGST (other state)' }); await expect(row).toContainText('₹100.00'); await expect(page.getByText('CGST')).toHaveCount(0); await pay(page, 'UPI'); const far = await finish(page, '₹2,100.00', 'Money received');
    const { id } = await db.invoice.findFirstOrThrow({ where: { businessId: shopId, number: far } }), tab = await page.context().newPage();
    for (const size of ['THERMAL_58', 'THERMAL_80', 'A4']) { // a long name stays on the paper, and its label on one line
      await go(tab, `/print/invoice/${id}?format=${size}`); await expect(tab.locator('.pd')).toContainText('Mumbai Boutique');
      expect(await tab.locator('.pd').evaluate((pd) => { const text = document.createRange(); return [...pd.querySelectorAll('*')].filter((e) => { text.selectNodeContents(e); const b = text.getBoundingClientRect(); return b.right > pd.getBoundingClientRect().right - 8 || (e.textContent === 'Customer' && b.height > 24); }).map((e) => e.outerHTML.slice(0, 80)); }), size).toEqual([]);
    }
    await tab.close();
  });
  await test.step('Bills: held while the price goes up, price changed under an open bill, more than the stock', async () => {
    await search(page).focus(); await scan(page, beltCode); await expect(payable(page)).toContainText('₹236'); await page.keyboard.press('F6'); await expect(page.getByText('Bill is on hold')).toBeVisible(); await changePrice(page, BELT, '295');
    await page.reload(); await expect(page.getByRole('button', { name: 'Held (1)' })).toBeVisible(); await page.keyboard.press('F7'); await dialog(page).getByRole('button', { name: 'Open', exact: true }).click(); await expect(items(page)).toContainText('held price'); await finish(page, '₹236.00');
    await search(page).focus(); await scan(page, sareeCode); await page.getByLabel(`Quantity of ${SAREE}`).fill('4'); await page.keyboard.press('Enter'); await expect(payable(page)).toContainText('₹8,400'); await finish(page, '₹8,400.00', 'Sell anyway'); await expect(page.getByText('Sold more than the stock shows')).toBeVisible();
    await search(page).focus(); await scan(page, kurtaCode); await expect(payable(page)).toContainText('₹1,050'); await changePrice(page, KURTA, '1155'); await page.keyboard.press('F12'); await expect(dialog(page)).toContainText('Something has changed'); await page.getByRole('button', { name: 'Update the bill' }).click(); await finish(page, '₹1,155.00');
  });

  const openBill = async (number: string) => { await go(page, `/invoices?q=${number}`); await page.getByRole('link', { name: number }).click(); await expect(page.getByRole('heading', { name: number })).toBeVisible(); };
  await test.step('A belt comes back; a UPI bill is cancelled', async () => {
    await openBill(bill.cash!); await page.getByRole('link', { name: 'Return items' }).click(); await page.getByLabel(`Quantity of ${BELT} coming back`).fill('1'); await expect(page.getByTestId('return-total')).toHaveText('₹236.00'); await page.getByLabel('Reason').fill('Too short');
    await page.getByRole('button', { name: 'Save return' }).click(); await expect(page.getByText('Give back ₹236.00')).toBeVisible();
    await openBill(bill.wrong!); await page.getByRole('button', { name: 'Cancel bill' }).click(); await dialog(page).getByLabel('Reason').fill('Customer left'); await dialog(page).getByLabel('Give the money back by').selectOption('UPI'); await dialog(page).getByRole('button', { name: 'Cancel the bill' }).click(); await expect(page.getByText('Reason: Customer left')).toBeVisible();
  });
  await test.step('Money: Asha pays a part, the supplier gets a part, rent, one damaged kurta', async () => {
    await go(page, '/payments/new?kind=CUSTOMER'); await page.getByRole('combobox', { name: 'Find a customer' }).fill('98765'); await page.getByRole('option', { name: /Asha/ }).click(); await expect(page.getByText('₹2,100.00').first()).toBeVisible(); await page.getByLabel('Amount (₹)').fill('1500'); await page.getByRole('button', { name: 'Save money received' }).click();
    await expect(page.getByText('₹1,500.00 received from Asha Patel')).toBeVisible(); const receipt = (await page.getByRole('link', { name: 'Print receipt' }).getAttribute('href'))!.replace('?auto=1', '');
    await go(page, receipt); await expect(page.locator('.pd')).toContainText('₹1,500.00'); await expect(page.locator('.pd')).toContainText(`For ${bill.credit}`); await expect(page.locator('.pd')).toContainText('Rupees One Thousand Five Hundred Only');
    await go(page, '/payments/new?kind=SUPPLIER'); await page.getByRole('combobox', { name: 'Find a supplier' }).fill('Surat'); await page.getByRole('option', { name: /Surat/ }).click(); await page.getByLabel('Amount (₹)').fill('2000'); await page.getByLabel('How').selectOption('BANK'); await page.getByRole('button', { name: 'Save payment' }).click(); await expect(page.getByText('₹2,000.00 paid to Surat Textiles')).toBeVisible();
    await go(page, '/expenses'); await page.getByRole('button', { name: 'Add expense' }).click(); await dialog(page).getByLabel('Category', { exact: true }).selectOption('Rent'); await dialog(page).getByLabel('Amount paid (₹)').fill('1500'); await dialog(page).getByRole('button', { name: 'Save expense' }).click(); await expect(page.getByRole('row', { name: /Rent/ })).toContainText('₹1,500.00');
    await go(page, '/stock'); await page.getByRole('button', { name: `Adjust stock of ${KURTA}` }).click(); await dialog(page).getByLabel('Reason').selectOption('DAMAGED'); await dialog(page).getByLabel('Quantity (PCS)').fill('1'); await dialog(page).getByRole('button', { name: 'Save' }).click(); await expect(page.getByRole('row', { name: KURTA })).toContainText('13 PCS');
  });

  await test.step('WhatsApp: the right bill and number; the group only when the customer agreed and the box is ticked; nothing is sent', async () => {
    await go(page, '/settings?tab=other'); await page.getByLabel('WhatsApp group link').fill(GROUP); await page.getByRole('button', { name: 'Save', exact: true }).click(); await expect(page.getByText('Saved')).toBeVisible();
    const outside: string[] = []; page.context().on('request', (q) => { if (!q.url().startsWith('http://localhost:3100') && /^http/.test(q.url())) outside.push(q.url()); });
    const send = async () => { await openBill(bill.credit!); await page.getByRole('button', { name: 'WhatsApp' }).click(); await expect(dialog(page)).toContainText(`Send bill ${bill.credit}`); };
    const link = async () => new URL((await dialog(page).getByRole('link', { name: 'Open WhatsApp' }).getAttribute('href'))!), tick = dialog(page).getByLabel('Add the invitation to our WhatsApp group');
    await send(); await expect(tick).toHaveCount(0); // Asha has not agreed
    await page.goto('/customers?q=Asha'); await page.getByRole('link', { name: 'Asha Patel' }).click(); await page.getByRole('button', { name: 'Edit' }).click(); await dialog(page).getByLabel(/WhatsApp group/).check(); await dialog(page).getByRole('button', { name: 'Save' }).click(); await expect(dialog(page)).toHaveCount(0);
    await send(); await expect(tick).not.toBeChecked(); let to = await link(); expect(to.origin + to.pathname).toBe('https://wa.me/919876543210');
    const text = to.searchParams.get('text')!; expect(text).toContain(`*Bill:* ${bill.credit}`); expect(text).toContain('₹2,100.00 (to pay: ₹600.00)'); expect(text).not.toContain(GROUP);
    await tick.check(); to = await link(); expect(to.searchParams.get('text')).toContain(GROUP);
    await dialog(page).getByLabel('Mobile number').fill('+91 91234 56789'); expect((await link()).pathname).toBe('/919123456789'); await dialog(page).getByLabel('Mobile number').fill('12345'); await expect(dialog(page).getByRole('button', { name: 'Open WhatsApp' })).toBeDisabled();
    const guest = await browser.newContext(), g = await guest.newPage(); await g.goto(text.match(/http\S+/)![0]); await expect(g.locator('.pd')).toContainText(bill.credit!); await expect(g.locator('.pd')).toContainText(SAREE); await guest.close();
    expect(outside).toEqual([]);
    await go(page, '/settings?tab=printing'); await page.getByLabel('Print as soon as a bill is saved').check(); await page.getByRole('button', { name: 'Save', exact: true }).click(); await expect(page.getByText('Saved')).toBeVisible();
  });

  await test.step('The cashier signs in, sells, and sees no cost or profit', async () => {
    const other = await browser.newContext(), p = await other.newPage(); await signIn(p, cashier, password, '/pos'); await scan(p, kurtaCode); await expect(p.getByRole('button', { name: /^Price and discount/ })).toHaveCount(0); const paper = other.waitForEvent('page'); await finish(p, '₹1,155.00');
    await expect((await paper).locator('.pd')).toContainText('₹1,155.00'); await (await paper).close(); // printed by itself, as set above
    await go(p, '/dashboard'); await expect(stat(p, 'Your sales today')).toHaveText('₹1,155.00'); await expect(p.locator('main')).not.toContainText(/profit|cost/i);
    await go(p, '/invoices'); await expect(p.getByRole('table', { name: 'Bills' }).getByRole('row')).toHaveCount(2); for (const path of ['/reports/profit-loss', '/purchases', '/settings', '/expenses']) { await p.goto(path); await expect(p).toHaveURL(/\/not-allowed$/); }
    await other.close();
  });

  await test.step('The dashboard and the reports say what was done', async () => {
    // Sales with GST: 1286 + 2100 + 1050 + 2100 + 900 + 236 + 2100 + 236 + 8400 + 1155 + 1155 = 20,718, less 236 back. The cancelled 472 does not count.
    await go(page, '/dashboard'); await expect(stat(page, 'Sales')).toHaveText('₹20,482.00'); await expect(page.locator('main')).toContainText('11 bills, with GST, after ₹236.00 returns');
    // Without GST 19,493.14 − cost 9,350 (a kurta costs 450: 10 at 400 and 10 at 500) − damaged 450 − rent 1,500
    await expect(stat(page, 'Net profit')).toHaveText('₹8,193.14'); await expect(stat(page, 'Customers owe you')).toHaveText('₹600.00'); await expect(stat(page, 'You owe suppliers')).toHaveText('₹3,000.00');
    await expect(stat(page, 'Purchases')).toHaveText('₹7,610.00'); await expect(stat(page, 'Expenses')).toHaveText('₹1,500.00'); await expect(stat(page, 'Cash in hand')).toHaveText('₹11,522.00'); await expect(page.getByText('do not match the account entries')).toHaveCount(0);
    const line = (name: string | RegExp) => page.getByRole('row', { name });
    await go(page, '/reports/profit-loss?range=today'); await expect(page.getByRole('region', { name: 'How much you earned' })).toContainText('You earned₹8,193.14'); await page.getByRole('link', { name: 'With GST', exact: true }).click(); await expect(page).toHaveURL(/gst=1/);
    await expect(page.getByRole('region', { name: 'How much you earned' })).toContainText('GST collected'); await expect(page.getByRole('region', { name: 'How much you earned' })).toContainText('You earned₹8,193.14'); await page.getByText('See all details').click(); await expect(line(/^Net sales/)).toContainText('₹19,493.14'); await expect(line(/^Less: cost/)).toContainText('₹9,350.00'); await expect(line(/^Gross profit/)).toContainText('₹9,693.14'); await expect(line(/^Net profit/)).toContainText('₹8,193.14');
    await go(page, '/reports/day-summary'); await expect(line(/^Cash received/)).toContainText('₹14,868.00'); await expect(line(/^Cash paid out/)).toContainText('₹2,846.00'); await expect(line(/^Expenses paid in cash/)).toContainText('₹1,500.00'); await expect(line(/^Cash at the end/)).toContainText('₹11,522.00');
    await go(page, '/reports/stock'); await expect(line(KURTA)).toContainText('12'); await expect(line(KURTA)).toContainText('₹5,400.00'); await expect(line(BELT)).toContainText('₹1,800.00'); await expect(line(SAREE)).toContainText('−1');
    await go(page, '/reports/gst?range=today'); await expect(page.locator('main')).toContainText('Verify with your accountant');
    await go(page, '/settings?tab=accounts'); await expect(line(/^Bank/)).toContainText('₹3,250.00');
    await go(page, '/customers?q=Asha'); await page.getByRole('link', { name: 'Asha Patel' }).click(); const st = page.getByRole('table', { name: 'Statement' }); await expect(st).toContainText(bill.credit!); await expect(st.getByRole('row').last()).toContainText('₹600.00');
  });
  expect(errors).toEqual([]);
});
