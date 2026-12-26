// Product pictures, prices from the product cards, and the two languages.
import { readFileSync } from 'node:fs';
import { test, type Page } from '@playwright/test';
import type { PrismaClient } from '../../src/generated/prisma/client';
import { connect, dialog, expect, items, open, product } from './kit';

let db: PrismaClient;
test.beforeAll(() => { db = connect(); });
test.afterAll(() => db.$disconnect());

/** The card of a product; the browser-test shop has more products than the screen shows at first. */
async function cardOf(page: Page, name: string) {
  const card = page.getByRole('list', { name: 'All products' }).getByRole('button', { name: new RegExp(name) }), more = page.getByRole('button', { name: 'Show more products' });
  await expect(async () => { if (!await card.count()) { await more.click({ timeout: 1000 }); expect(await card.count()).toBe(1); } }).toPass({ timeout: 20_000, intervals: [50] });
  return card;
}

test('a picture added to a product shows on its card; the card sets the price for this bill only', async ({ page }) => {
  const a = await product(db, 100, 'Card Kurta'); await open(page, 'admin', `/products?q=${encodeURIComponent(a.name)}`);
  await page.getByRole('button', { name: `Edit ${a.name}` }).click();
  await dialog(page).locator('input[type=file]').setInputFiles({ name: 'k.jpg', mimeType: 'image/jpeg', buffer: readFileSync('prisma/demo/kurti.jpg') });
  await expect(dialog(page).getByRole('button', { name: 'Change picture' })).toBeVisible(); await dialog(page).getByRole('button', { name: 'Save product' }).click(); await expect(dialog(page)).toHaveCount(0);
  await expect.poll(() => db.productImage.count({ where: { productId: a.id } })).toBe(1);
  await page.goto('/pos'); await page.waitForLoadState('networkidle');
  const card = await cardOf(page, a.name), img = card.locator('img');
  await expect(img).toBeVisible(); await expect.poll(() => img.evaluate((e: HTMLImageElement) => e.naturalWidth)).toBeGreaterThan(0);
  await card.click(); await dialog(page).getByLabel('Price on this bill (₹)').fill('85.50'); await dialog(page).getByLabel('Quantity').fill('2'); await dialog(page).getByRole('button', { name: 'Add to bill' }).click();
  await expect(items(page)).toContainText('price changed'); await expect(page.getByTestId('payable')).toContainText('₹171');
  expect(Number((await db.product.findUniqueOrThrow({ where: { id: a.id } })).salePrice)).toBe(100);
});

test('staff who may not change prices add from the card at once', async ({ page }) => {
  const a = await product(db, 100, 'Staff Kurta'); await open(page, 'staff');
  await (await cardOf(page, a.name)).click(); await expect(items(page)).toContainText(a.name); await expect(dialog(page)).toHaveCount(0);
});

test('a mobile number and name typed on the bill make a customer once, and WhatsApp opens with the bill', async ({ page, context }) => {
  const a = await product(db, 100, 'Number Kurta'), phone = `9${String(Date.now()).slice(-9)}`; await open(page, 'staff');
  const link = async () => { const tab = context.waitForEvent('request', (r) => r.url().startsWith('https://wa.me/')); await page.keyboard.press('F12'); await page.getByRole('button', { name: 'Sell anyway' }).click(); return new URL((await tab).url()); };
  await (await cardOf(page, a.name)).click(); await page.getByLabel('Mobile number').fill('12345'); await page.keyboard.press('F12'); await expect(page.getByText('Enter a 10-digit mobile number')).toBeVisible();
  await page.getByLabel('Mobile number').fill(phone); await page.getByLabel('Customer name').fill('Walk Buyer'); await page.getByLabel('Address').fill('12, Station Road');
  const sent = await link(); expect(sent.pathname).toBe(`/91${phone}`); expect(sent.searchParams.get('text')).toContain('₹100.00'); await page.bringToFront(); await expect(page.getByText('Bill saved')).toBeVisible();
  await page.getByRole('button', { name: /^New bill/ }).click(); await (await cardOf(page, a.name)).click(); await page.getByLabel('Mobile number').fill(phone); await expect(page.getByRole('button', { name: 'Walk Buyer', exact: true })).toBeVisible(); // known now
  await link(); await expect.poll(() => db.invoice.count({ where: { customerPhone: phone, customerName: 'Walk Buyer' } })).toBe(2); expect(await db.party.count({ where: { phone } })).toBe(1);
  const { id } = await db.invoice.findFirstOrThrow({ where: { customerPhone: phone } }); await page.goto(`/print/invoice/${id}?format=THERMAL_80`);
  for (const t of ['Walk Buyer', phone, '12, Station Road', 'PAID', 'THANK YOU']) await expect(page.locator('.pd')).toContainText(t);
});

for (const tag of ['', '@phone ']) test(`${tag}Gujarati and back, and the choice is remembered`, async ({ page }) => {
  await open(page, 'admin', '/dashboard'); await page.getByRole('button', { name: 'ગુજરાતી' }).click();
  await expect(page.locator('main')).toContainText('ગ્રાહકો પાસે લેવાના'); await expect(page.locator('html')).toHaveAttribute('lang', 'gu');
  await page.goto('/reports'); await expect(page.locator('main')).toContainText('ગ્રાહકોએ કેવી રીતે ચૂકવ્યું');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole('button', { name: 'English' }).click(); await expect(page.locator('main')).toContainText('How customers paid');
});
