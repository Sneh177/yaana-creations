// Reports and dashboard in the browser. Read-only: works on whatever is in the browser-test database.
import { readXlsx } from '../xlsx';
import { test, type Page } from '@playwright/test';
import { expect } from './kit';

test.describe.configure({ timeout: 120_000 }); // the dev server compiles a page on its first visit

const ADMIN = { user: 'admin', pw: process.env.SEED_ADMIN_PASSWORD! };
const STAFF = { user: 'staff', pw: process.env.SEED_STAFF_PASSWORD! };
async function signIn(page: Page, who: { user: string; pw: string }) {
  await page.goto('/login');
  await page.getByLabel('Username or email').fill(who.user);
  await page.getByLabel('Password', { exact: true }).fill(who.pw);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).not.toHaveURL(/\/login/);
}
const ALL = ['day-summary', 'my-sales', 'sales', 'sales-products', 'sales-sizes', 'sales-colours', 'sales-modes', 'sales-staff', 'best-sellers', 'sales-trend', 'profit-loss', 'profit-products', 'profit-bills', 'purchases', 'purchases-suppliers', 'expenses', 'stock', 'stock-low', 'stock-movements', 'outstanding', 'gst'];

test('Admin opens every report from the list, and each one downloads as Excel', async ({ page }) => {
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await signIn(page, ADMIN);
  await page.goto('/reports');
  for (const name of ['Sales', 'Best-selling products', 'Best-selling sizes', 'Best-selling colours', 'How customers paid']) await expect(page.getByRole('heading', { name, exact: true })).toBeVisible();
  await page.getByText('All detailed reports').click();
  for (const id of ALL) await expect(page.locator(`a[href="/reports/${id}"]`), id).toBeVisible();
  for (const id of ALL) {
    expect((await page.goto(`/reports/${id}`))!.status(), id).toBe(200);
    await expect(page.getByRole('link', { name: 'Download Excel' })).toBeVisible();
    const file = await page.request.get(`/api/exports/${id}`);
    expect(file.status(), id).toBe(200); expect(readXlsx(await file.body()).length, id).toBeGreaterThan(4);
  }
  expect((await page.goto('/reports/nope'))!.status()).toBe(404);
  expect((await page.request.get('/api/exports/nope')).status()).toBe(404);
  expect(errors).toEqual([]);
});

test('the period stays in the address, and the download asks for the same days', async ({ page }) => {
  await signIn(page, ADMIN);
  await page.goto('/reports/profit-loss');
  for (const [box, day] of [['From date', '01 Dec 2026'], ['To date', '05 Dec 2026']] as const) { await page.getByRole('button', { name: box }).click(); await page.getByRole('dialog', { name: 'Choose a date' }).getByRole('button', { name: day }).click(); }
  await page.getByRole('button', { name: 'Show' }).click();
  await expect(page).toHaveURL(/range=custom&from=2026-12-01&to=2026-12-05/);
  await expect(page.getByText('01 Dec 2026 to 05 Dec 2026')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Download Excel' })).toHaveAttribute('href', '/api/exports/profit-loss?range=custom&from=2026-12-01&to=2026-12-05');
  await expect(page.getByRole('region', { name: 'How much you earned' })).toContainText(/You (earned|lost)/);
  await page.getByText('See all details').click(); await expect(page.getByRole('row', { name: /Net profit/ })).toBeVisible();
});

test('Billing Staff: own sales only, on the page and in downloads (T28)', async ({ page, request }) => {
  expect((await request.get('/api/exports/sales')).status()).toBe(401);
  await signIn(page, STAFF);
  await page.goto('/reports');
  await expect(page.locator('main a[href^="/reports/"]')).toHaveCount(1);
  for (const id of ['profit-loss', 'best-sellers', 'stock', 'sales']) {
    await page.goto(`/reports/${id}`); await expect(page).toHaveURL(/\/not-allowed$/);
    expect((await page.request.get(`/api/exports/${id}`)).status(), id).toBe(403);
  }
  expect((await page.request.get('/api/exports/my-sales')).status()).toBe(200);
  await page.goto('/dashboard');
  await expect(page.getByText('Your sales today')).toBeVisible();
  for (const word of ['Net profit', 'Cash in hand', 'Customers owe you', 'Purchases']) await expect(page.locator('main').getByText(word)).toHaveCount(0);
});

for (const tag of ['', '@phone ']) test(`${tag}dashboard and reports fit the screen`, async ({ page }) => {
  await signIn(page, ADMIN);
  for (const path of ['/dashboard', '/reports', '/reports/sales', '/reports/gst', '/reports/best-sellers', '/reports/profit-loss']) {
    await page.goto(path);
    expect(await page.locator('main').evaluate((m) => m.scrollWidth - m.clientWidth), path).toBeLessThanOrEqual(0);
  }
});
