// Billing screen against the shared dev database: every test makes its own product. Needs the seeded users (npm run db:seed).
import { randomInt, randomUUID } from 'node:crypto';
import { expect as base, test, type Page } from '@playwright/test';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../src/generated/prisma/client';

const PW = { admin: process.env.SEED_ADMIN_PASSWORD!, staff: process.env.SEED_STAFF_PASSWORD! };
const expect = base.configure({ timeout: 20_000 }); test.setTimeout(120_000); // the dev server compiles a page on its first visit
let db: PrismaClient;
test.beforeAll(() => { db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) }); });
test.afterAll(() => db.$disconnect());

/** No stock and no cost, so nothing here touches the stock value of the dev shop; finishing asks the stock question. */
async function product(price: number) {
  const user = await db.user.findUniqueOrThrow({ where: { username: 'admin' } }), id = randomUUID(), name = `E2E Shirt ${id.slice(0, 6)}`, barcode = `99${String(randomInt(1e10)).padStart(10, '0')}0`;
  await db.product.create({ data: { id, businessId: user.businessId, name, barcode, salePrice: price } });
  return { id, name, barcode };
}
async function open(page: Page, who: 'admin' | 'staff', path = '/pos') {
  await page.goto(`/login?next=${path}`);
  await page.getByLabel('Username or email').fill(who); await page.getByLabel('Password', { exact: true }).fill(PW[who]); await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL((u) => u.pathname === path); await page.waitForLoadState('networkidle');
}
const search = (page: Page) => page.getByRole('combobox', { name: 'Scan or search a product' });
const scan = async (page: Page, code: string) => { await expect(search(page)).toBeFocused(); await page.keyboard.type(code); await page.keyboard.press('Enter'); };
const items = (page: Page) => page.getByRole('list', { name: 'Items on this bill' });
const noSideScroll = (page: Page) => page.evaluate(() => { const m = document.querySelector('main')!; return document.documentElement.scrollWidth <= window.innerWidth && m.scrollWidth <= m.clientWidth; });
async function finish(page: Page) {
  await page.keyboard.press('F12'); await page.getByRole('button', { name: 'Sell anyway' }).click(); await expect(page.getByText('Bill saved')).toBeVisible();
}

test('Three scans and cash: under 20 seconds, change shown, survives a reload', async ({ page, context }) => {
  const a = await product(100), b = await product(250.5); await open(page, 'staff'); const start = Date.now();
  await scan(page, a.barcode); await scan(page, b.barcode); await scan(page, a.barcode);
  await expect(items(page).getByRole('listitem')).toHaveCount(2); await expect(page.getByTestId('payable')).toContainText('₹45');
  await page.getByLabel('Cash received (₹)').fill('500'); await finish(page); await expect(page.getByTestId('change')).toContainText('₹4'); expect(Date.now() - start).toBeLessThan(20_000);
  for (const p of context.pages()) if (p !== page) await p.close();
  await page.bringToFront(); await scan(page, b.barcode); await page.reload(); await expect(items(page)).toContainText(b.name); // the open bill is still here
  await scan(page, '0000000000000'); await expect(page.getByText('No product has the barcode')).toBeVisible();
  await page.keyboard.press('F1'); await page.getByRole('button', { name: 'Clear and start new' }).click(); await expect(items(page)).toHaveCount(0);
});

test('Hold, resume at the held price, and the payment keys', async ({ page }) => {
  const a = await product(100); await open(page, 'staff'); await scan(page, a.barcode); await page.keyboard.press('F6'); await expect(page.getByText('Bill is on hold')).toBeVisible();
  await db.product.update({ where: { id: a.id }, data: { salePrice: 120 } }); await page.reload(); await expect(search(page)).toBeFocused(); await page.keyboard.press('F7');
  await page.getByRole('dialog').getByRole('button', { name: 'Open', exact: true }).first().click(); await expect(items(page)).toContainText(a.name); await expect(page.getByTestId('payable')).toContainText('₹100');
  await expect(search(page)).toBeFocused(); await page.keyboard.press('+'); await expect(items(page).getByRole('listitem')).toHaveCount(2); await expect(page.getByTestId('payable')).toContainText('₹220');
  await page.keyboard.press('2'); await expect(page.getByRole('button', { name: 'UPI' })).toHaveAttribute('aria-pressed', 'true'); await expect(page.getByRole('group', { name: 'How the customer pays' }).getByRole('button')).toHaveCount(2);
  await expect(search(page)).toBeFocused(); await page.keyboard.press('1'); await expect(page.getByRole('button', { name: 'Cash' })).toHaveAttribute('aria-pressed', 'true'); await finish(page);
});

test('UPI from the paper bill: printed before the customer pays, with the exact amount and no PAID stamp', async ({ page, context }) => {
  const shop = await db.business.findFirstOrThrow({ where: { users: { some: { username: 'admin' } } }, select: { id: true, upiId: true } });
  await db.business.update({ where: { id: shop.id }, data: { upiId: 'shop@okbank' } });
  try {
    const a = await product(1199); await open(page, 'admin'); await scan(page, a.barcode); await page.getByLabel('Mobile number').fill('9000000001'); await page.getByRole('button', { name: 'UPI' }).click(); await page.getByRole('button', { name: /^Finish/ }).click();
    await page.getByRole('button', { name: 'Print bill first' }).click(); const tab = context.waitForEvent('page', (p) => p.url() === 'about:blank' || p.url().includes('/print/'));
    await page.getByRole('button', { name: 'Sell anyway' }).click(); const paper = await tab;
    await expect(page.getByText('Check that ₹1,199.00 has arrived')).toBeVisible(); await expect(paper).toHaveURL(/pay=1/);
    await expect(paper.getByAltText('UPI code to pay ₹1,199.00')).toBeVisible(); await expect(paper.getByText('Scan to pay ₹1,199.00 by UPI')).toBeVisible(); await expect(paper.locator('.stamp')).toHaveCount(0);
    expect(context.pages().filter((p) => /whatsapp|wa\.me/.test(p.url()))).toEqual([]); // that bill would say PAID
    const id = /invoice\/([^?]+)/.exec(paper.url())![1]; await paper.goto(`/print/invoice/${id}?format=THERMAL_80`);
    await expect(paper.locator('.stamp')).toBeVisible(); await expect(paper.getByAltText('UPI code to pay ₹1,199.00')).toBeVisible();
  } finally { await db.business.update({ where: { id: shop.id }, data: { upiId: shop.upiId } }); }
});

test('A bill, then a return of one piece', async ({ page }) => {
  const a = await product(100); await open(page, 'admin'); await scan(page, a.barcode); await scan(page, a.barcode); await finish(page);
  await page.getByRole('link', { name: 'See the bill' }).click(); await expect(page.getByText('Cost missing')).toBeVisible(); await page.getByRole('link', { name: 'Return items' }).click();
  await page.getByLabel(`Quantity of ${a.name} coming back`).fill('3'); await expect(page.getByText('Only 2 PCS left')).toBeVisible();
  await page.getByLabel(`Quantity of ${a.name} coming back`).fill('1'); await expect(page.getByTestId('return-total')).toHaveText('₹100.00'); await page.getByLabel('Reason').fill('Wrong size'); await page.getByRole('button', { name: 'Save return' }).click();
  await expect(page.getByText('Return saved: CN/')).toBeVisible(); await page.getByRole('link', { name: 'See the bill' }).click(); await expect(page.getByText('1 PCS returned')).toBeVisible(); await expect(page.getByRole('button', { name: 'Cancel bill' })).toHaveCount(0);
});

test('A new customer buys on credit, then the admin cancels the bill', async ({ page }) => {
  const a = await product(100), who = `E2E Buyer ${a.id.slice(0, 6)}`; await open(page, 'admin'); await scan(page, a.barcode); await page.keyboard.press('F4');
  await page.locator('#c-name').fill(who); await page.getByRole('button', { name: 'Save and use' }).click(); await expect(page.getByRole('button', { name: who })).toBeVisible();
  await page.getByLabel('Cash received (₹)').fill('0'); await expect(page.getByText('Customer owes')).toBeVisible(); await finish(page); await page.getByRole('link', { name: 'See the bill' }).click(); await expect(page.getByText('Unpaid', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Cancel bill' }).click(); await page.getByLabel('Reason').fill('Rung up twice'); await page.getByRole('button', { name: 'Cancel the bill' }).click();
  await expect(page.getByText('Reason: Rung up twice')).toBeVisible(); await expect(page.getByRole('link', { name: 'Return items' })).toHaveCount(0);
  const moves = await db.stockMovement.findMany({ where: { productId: a.id } }); expect([moves.length, moves.reduce((t, m) => t + Number(m.qtyChange), 0)]).toEqual([2, 0]);
});

test('Phone: no sideways scroll, Finish always in view @phone', async ({ page }) => {
  const a = await product(100); await open(page, 'staff'); await scan(page, a.barcode); await expect(items(page)).toContainText(a.name);
  await expect(page.getByRole('button', { name: /^Finish/ })).toBeInViewport(); expect(await noSideScroll(page)).toBe(true); await page.goto('/invoices'); expect(await noSideScroll(page)).toBe(true);
});
