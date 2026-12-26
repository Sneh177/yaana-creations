// Things that go wrong at a real counter: the scanner fires at the wrong moment, the internet drops, two tabs, double clicks, half-typed pages.
import { test, type Page } from '@playwright/test';
import type { PrismaClient } from '../../src/generated/prisma/client';
import { connect, dialog, expect, items, open, product, scan, scanner, search } from './kit';

test.describe.configure({ timeout: 180_000 });
let db: PrismaClient;
test.beforeAll(() => { db = connect(); });
test.afterAll(() => db.$disconnect());
const payable = (page: Page) => page.getByTestId('payable');
const billsWith = (productId: string) => db.invoiceLine.count({ where: { productId, invoice: { status: 'FINAL' } } });

test('a scan always adds the item, wherever the cursor is, and never finishes the bill or fills a money box', async ({ page }) => {
  const a = await product(db, 100), b = await product(db, 50); await open(page, 'staff'); await scan(page, a.barcode);
  await page.getByLabel('Cash received (₹)').fill('500'); await scanner(page, b.barcode);
  await expect(items(page).getByRole('listitem')).toHaveCount(2); await expect(page.getByLabel('Cash received (₹)')).toHaveValue('500'); await expect(payable(page)).toContainText('₹150');
  await page.getByLabel(`Quantity of ${a.name}`).click(); await scanner(page, a.barcode);
  await expect(page.getByLabel(`Quantity of ${a.name}`)).toHaveValue('2'); await expect(payable(page)).toContainText('₹250');
  await page.getByLabel(`Quantity of ${a.name}`).fill('4'); await scanner(page, a.barcode); await expect(page.getByLabel(`Quantity of ${a.name}`)).toHaveValue('5'); await expect(payable(page)).toContainText('₹550');
  await page.getByRole('button', { name: 'UPI' }).click(); await page.getByLabel('Reference').click(); await scanner(page, b.barcode);
  await expect(payable(page)).toContainText('₹600'); await expect(page.getByLabel('Reference')).toHaveValue('');
  expect(await billsWith(a.id)).toBe(0);
});

test('a scan while a question is open does not answer it', async ({ page }) => {
  const a = await product(db, 100); await open(page, 'staff'); await scan(page, a.barcode);
  await page.getByRole('button', { name: 'UPI' }).click(); await page.keyboard.press('F12'); await expect(page.getByRole('button', { name: 'Money received' })).toBeFocused();
  await scanner(page, a.barcode); await page.waitForTimeout(500);
  await expect(page.getByRole('button', { name: 'Money received' })).toBeVisible(); await expect(dialog(page)).toContainText('₹100.00');
  await page.keyboard.press('Enter'); await expect(page.getByRole('button', { name: 'Sell anyway' })).toBeFocused(); // a person's Enter still works
  await scanner(page, a.barcode); await page.waitForTimeout(500); expect(await billsWith(a.id)).toBe(0);
  await page.keyboard.press('Enter'); await expect(page.getByText('Bill saved')).toBeVisible(); expect(await billsWith(a.id)).toBe(1);
});

for (const [name, reaches] of [['the request never arrives', false], ['the answer is lost after saving', true]] as const) {
  test(`no answer while finishing (${name}): the bill stays, and trying again saves it once`, async ({ page }) => {
    const a = await product(db, 100); await open(page, 'staff'); await scan(page, a.barcode);
    await page.keyboard.press('F12'); await expect(page.getByRole('button', { name: 'Sell anyway' })).toBeVisible();
    await page.route('**/pos', async (r) => { if (r.request().method() !== 'POST') return r.fallback(); if (reaches) await r.fetch(); await r.abort('connectionreset'); });
    await page.keyboard.press('Enter'); await expect(page.getByText('No answer from the server. The bill is still here.')).toBeVisible();
    await expect(items(page)).toContainText(a.name); expect(await billsWith(a.id)).toBe(reaches ? 1 : 0);
    await page.unroute('**/pos'); await page.reload(); await expect(items(page)).toContainText(a.name); // even after a reload
    await page.keyboard.press('F12'); await page.getByRole('button', { name: 'Sell anyway' }).or(page.getByText('Bill saved')).first().waitFor();
    if (await page.getByRole('button', { name: 'Sell anyway' }).isVisible()) await page.keyboard.press('Enter');
    await expect(page.getByText('Bill saved')).toBeVisible(); expect(await billsWith(a.id)).toBe(1);
  });
}

test('slow connection and double clicks: one bill, and the bill cannot change while it is saved', async ({ page }) => {
  const a = await product(db, 100); await open(page, 'staff'); await scan(page, a.barcode); await page.keyboard.press('F12'); const yes = page.getByRole('button', { name: 'Sell anyway' }); await yes.waitFor();
  await page.route('**/pos', async (r) => { await new Promise((ok) => setTimeout(ok, 2500)); await r.continue(); });
  await yes.dblclick(); await expect(page.getByRole('button', { name: 'Saving bill…' })).toBeDisabled();
  await page.keyboard.press('F12'); await page.keyboard.press('+'); await scanner(page, a.barcode); await expect(payable(page)).toContainText('₹100');
  await expect(page.getByText('Bill saved')).toBeVisible(); expect(await billsWith(a.id)).toBe(1);
  expect(Number((await db.invoiceLine.findFirstOrThrow({ where: { productId: a.id } })).qty)).toBe(1);
});

test('two tabs with the same open bill save it once', async ({ page, context }) => {
  const a = await product(db, 100); await open(page, 'staff'); await scan(page, a.barcode); await expect(items(page)).toContainText(a.name);
  const other = await context.newPage(); await other.goto('/pos'); await expect(items(other)).toContainText(a.name); await other.waitForLoadState('networkidle');
  await page.bringToFront(); await page.keyboard.press('F12'); await page.getByRole('button', { name: 'Sell anyway' }).click(); await expect(page.getByText('Bill saved')).toBeVisible();
  await other.bringToFront(); await expect(search(other)).toBeFocused(); await other.keyboard.press('+'); await other.keyboard.press('F12'); await other.getByRole('button', { name: 'Sell anyway' }).or(other.getByRole('link', { name: 'See the saved bill' })).first().waitFor();
  if (await other.getByRole('button', { name: 'Sell anyway' }).isVisible()) await other.keyboard.press('Enter');
  await expect(other.getByRole('link', { name: 'See the saved bill' })).toBeVisible(); expect(await billsWith(a.id)).toBe(1);
});

test('keyboard only, from the first item to the next bill', async ({ page }) => {
  const a = await product(db, 100); await open(page, 'admin'); await expect(search(page)).toBeFocused();
  await page.keyboard.type(a.name, { delay: 60 }); await page.keyboard.press('Enter'); await expect(items(page)).toContainText(a.name);
  await page.waitForTimeout(600); await page.keyboard.press('+'); await page.keyboard.press('F8'); await expect(page.locator('#d-value')).toBeFocused(); await page.keyboard.type('10', { delay: 60 }); await page.keyboard.press('Enter');
  await expect(payable(page)).toContainText('₹180'); await expect(search(page)).toBeFocused();
  await page.keyboard.press('2'); await expect(page.getByRole('button', { name: 'UPI' })).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Enter'); await expect(page.getByRole('button', { name: 'Money received' })).toBeFocused(); await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Sell anyway' })).toBeFocused(); await page.keyboard.press('Enter'); await expect(page.getByText('Bill saved')).toBeVisible();
  await page.keyboard.press('Enter'); await expect(page.getByText('Click a product, or scan its barcode.')).toBeVisible();
});

test('a half-typed purchase survives Back, a reload and a scan in a price box; closing it on purpose empties it', async ({ page }) => {
  const a = await product(db, 100), b = await product(db, 50); await open(page, 'admin', '/purchases'); await page.getByRole('link', { name: 'New purchase' }).click();
  await expect(page.getByRole('combobox', { name: 'Find a supplier' })).toBeFocused(); await search(page).click(); await scanner(page, a.barcode);
  await page.getByLabel(/^Price without GST/).fill('80'); await scanner(page, b.barcode); // the cursor is still in the price box
  await expect(page.getByLabel(/^Quantity/)).toHaveCount(2); await expect(page.getByLabel(/^Price without GST/).first()).toHaveValue('80');
  await page.goBack(); await expect(page.getByRole('link', { name: 'New purchase' })).toBeVisible(); await page.getByRole('link', { name: 'New purchase' }).click();
  await expect(page.getByText('This purchase is not saved yet')).toBeVisible(); await expect(page.getByLabel(/^Price without GST/).first()).toHaveValue('80');
  await page.reload(); await expect(page.getByLabel(/^Price without GST/).first()).toHaveValue('80');
  await page.getByRole('button', { name: 'Start again' }).click(); await dialog(page).getByRole('button', { name: 'Remove everything' }).click(); await expect(page.getByText('No items yet')).toBeVisible();
  await page.reload(); await expect(page.getByText('No items yet')).toBeVisible(); await search(page).click(); await scanner(page, a.barcode); await page.getByRole('link', { name: 'Close without saving' }).click();
  await dialog(page).getByRole('button', { name: 'Keep it' }).click(); await expect(page.getByLabel(/^Quantity/)).toHaveValue('1');
  await page.getByRole('link', { name: 'Close without saving' }).click(); await dialog(page).getByRole('button', { name: 'Remove everything' }).click(); await expect(page).toHaveURL(/\/purchases$/);
  await page.goto('/purchases/new'); await expect(page.getByText('No items yet')).toBeVisible();
});

test('Signed out in the middle of a bill: nothing is saved, and the bill is back after signing in', async ({ page, context }) => {
  const p = await product(db, 100); await open(page, 'staff'); await scan(page, p.barcode); await expect(items(page)).toContainText(p.name);
  await context.clearCookies(); await page.keyboard.press('F12');
  await expect(page.getByText(/sign in/i).first()).toBeVisible();
  expect(await db.invoiceLine.count({ where: { productId: p.id } })).toBe(0);
  await open(page, 'staff'); await expect(items(page)).toContainText(p.name);
});
