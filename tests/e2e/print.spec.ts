// Print pages, PDF and the shared link in the browser, on a bill each test makes for itself in the shared dev database.
import { randomInt, randomUUID } from 'node:crypto';
import { expect as base, test, type Page } from '@playwright/test';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../src/generated/prisma/client';

const expect = base.configure({ timeout: 20_000 }); // the development server compiles pages on first use
test.setTimeout(120_000);
test.use({ trace: 'off' });
let db: PrismaClient;
test.beforeAll(() => { db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) }); });
test.afterAll(() => db.$disconnect());

/** Signs in, sells one new product without stock or cost, and opens the bill. Returns the bill's id. */
async function open(page: Page, who: 'admin' | 'staff') {
  const user = await db.user.findUniqueOrThrow({ where: { username: 'admin' } }), id = randomUUID(), barcode = `98${String(randomInt(1e10)).padStart(10, '0')}0`;
  await db.product.create({ data: { id, businessId: user.businessId, name: `E2E Print ${id.slice(0, 6)}`, barcode, salePrice: 100 } });
  await page.goto('/login?next=/pos');
  await page.getByLabel('Username or email').fill(who);
  await page.getByLabel('Password', { exact: true }).fill(who === 'admin' ? process.env.SEED_ADMIN_PASSWORD! : process.env.SEED_STAFF_PASSWORD!);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL((u) => u.pathname === '/pos');
  await page.waitForLoadState('networkidle');
  await expect(page.getByRole('combobox', { name: 'Scan or search a product' })).toBeFocused();
  await page.keyboard.type(barcode); await page.keyboard.press('Enter');
  await expect(page.getByRole('list', { name: 'Items on this bill' }).getByRole('listitem')).toHaveCount(1);
  await page.keyboard.press('F12');
  await page.getByRole('button', { name: 'Sell anyway' }).click();
  await page.getByRole('link', { name: 'See the bill' }).click();
  await expect(page).toHaveURL(/\/invoices\/[\w-]{36}/);
  return page.url().split('/invoices/')[1]!.slice(0, 36);
}

test('staff print a bill in every size; auto=1 prints once; the PDF downloads', async ({ page }) => {
  await page.addInitScript(() => { window.print = () => { sessionStorage.setItem('prints', String(Number(sessionStorage.getItem('prints') ?? 0) + 1)); }; });
  const id = await open(page, 'staff'), prints = () => page.evaluate(() => sessionStorage.getItem('prints'));
  await page.goto(`/print/invoice/${id}?format=THERMAL_80&auto=1`);
  await expect.poll(prints).toBe('1');
  await page.reload();
  await expect(page.locator('.pd')).toBeVisible();
  await page.waitForTimeout(500);
  expect(await prints()).toBe('1'); // a reload does not print again
  for (const name of ['58 mm', 'A4', '80 mm']) {
    await page.getByRole('link', { name, exact: true }).click();
    await expect(page.getByRole('link', { name, exact: true })).toHaveAttribute('aria-current', 'page');
    expect(await page.locator('.pd').evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
  }
  await page.emulateMedia({ media: 'print' });
  await expect(page.getByRole('button', { name: 'Print' })).toBeHidden();
  const pdf = await page.request.get(`/api/invoices/${id}/pdf`);
  expect([pdf.status(), pdf.headers()['content-type'], (await pdf.body()).subarray(0, 5).toString()]).toEqual([200, 'application/pdf', '%PDF-']);
  expect((await page.request.get(`/print/debit-note/${id}`)).url()).toContain('/not-allowed'); // purchase prices are Admin only
});

test('print pages and PDF need sign-in; a shared link does not, until it is stopped', async ({ page, browser }) => {
  const id = await open(page, 'admin'), visitor = await browser.newContext(), out = await visitor.newPage();
  await out.goto(`/print/invoice/${id}`);
  await expect(out).toHaveURL(/\/login/);
  expect((await visitor.request.get(`/api/invoices/${id}/pdf`)).status()).toBe(401);

  await page.goto(`/invoices/${id}`);
  await page.getByRole('button', { name: 'WhatsApp' }).click();
  const d = page.getByRole('dialog'), send = d.getByRole('link', { name: 'Open WhatsApp' });
  await d.getByLabel('Mobile number').fill('98765 43210');
  const href = (await send.getAttribute('href'))!, text = new URL(href).searchParams.get('text')!, url = /https?:\S+\/share\/[\w-]{22}/.exec(text)![0];
  expect(href).toMatch(/^https:\/\/wa\.me\/919876543210\?text=/);

  const shared = await out.goto(url), body = await shared!.text();
  expect(shared!.status()).toBe(200);
  await expect(out.locator('.pd')).toBeVisible();
  for (const p of [page, out]) {
    await p.setViewportSize({ width: 390, height: 844 });
    expect(await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  }
  expect(body).toContain('noindex'); expect(body).not.toContain(id); expect(body).not.toMatch(/unitCost|costTotal|avg4/);
  expect((await visitor.request.get(`${url}/pdf`)).headers()['content-type']).toBe('application/pdf');

  await d.getByRole('button', { name: 'Stop this link from working' }).click();
  await expect(page.getByText('The link no longer works.')).toBeVisible();
  expect((await out.goto(url))!.status()).toBe(404); expect((await visitor.request.get(`${url}/pdf`)).status()).toBe(404);
  await visitor.close();
});
