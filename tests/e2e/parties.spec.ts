// Customers, settings, users, history and the forced password change, on the dev database (own rows, unique names).
import { readXlsx } from '../xlsx';
import { randomBytes } from 'node:crypto';
import { expect as base, test, type Page } from '@playwright/test';

const expect = base.configure({ timeout: 30_000 }); // the dev server compiles each page on first use
test.describe.configure({ timeout: 300_000 });
const tag = Date.now().toString(36);
async function signIn(page: Page, user: string, pw: string) {
  await page.goto('/login');
  await page.getByLabel('Username or email').fill(user);
  await page.getByLabel('Password', { exact: true }).fill(pw);
  await page.getByRole('button', { name: 'Sign in' }).click();
}
const fits = async (page: Page) => expect(await page.locator('#main').evaluate((m) => m.scrollWidth - m.clientWidth)).toBeLessThanOrEqual(1);

test('Admin adds a customer with an opening balance and sees the statement; history shows it', async ({ page }) => {
  await signIn(page, 'admin', process.env.SEED_ADMIN_PASSWORD!); await expect(page).toHaveURL(/dashboard$/);
  await page.goto('/customers'); await page.getByRole('button', { name: 'Add customer' }).click();
  await page.getByLabel('Name', { exact: true }).fill(`E2E ${tag}`); await page.getByLabel(/^Phone/).fill('123'); await page.getByLabel(/^Opening balance/).fill('250.50'); await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Enter a 10-digit phone number').first()).toBeVisible();
  await page.getByLabel(/^Phone/).fill(''); await page.getByLabel(/^GSTIN/).fill('27AAPFU0939F1ZV'); await expect(page.getByLabel(/^State/)).toHaveValue('27'); await page.getByRole('button', { name: 'Save' }).click();
  await expect(page).toHaveURL(/\/customers\/[0-9a-f-]{36}$/); await expect(page.getByText('They owe us').first()).toBeVisible(); await expect(page.getByRole('table', { name: 'Statement' }).getByText('₹250.50').last()).toBeVisible();
  const excel = await page.request.get(`${page.url()}/excel`); expect(excel.status()).toBe(200); expect(readXlsx(await excel.body()).at(-1)!.at(-1)).toBe('250.50');
  await fits(page); if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/party.png` });
  await page.goto('/audit?type=Party'); await expect(page.getByText(`E2E ${tag}`).first()).toBeVisible();
  for (const [size, w, h] of [['wide', 1440, 900], ['phone', 390, 844]] as const) {
    await page.setViewportSize({ width: w, height: h });
    for (const u of ['/customers', '/suppliers', '/settings', '/settings?tab=billing', '/settings?tab=printing', '/settings?tab=accounts', '/settings?tab=other', '/users', '/audit']) {
      await page.goto(u); await expect(page.getByRole('heading', { level: 1 }).last()).toBeVisible(); await fits(page);
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${size}${u.replace(/\W+/g, '-')}.png` });
    }
  }
});

test('a new Billing Staff user must choose a password first, and cannot open Admin pages', async ({ page, browser }) => {
  const first = `F-${randomBytes(9).toString('hex')}`, own = `O-${randomBytes(9).toString('hex')}`, name = `e2e-${tag}`;
  await signIn(page, 'admin', process.env.SEED_ADMIN_PASSWORD!); await expect(page).toHaveURL(/dashboard$/); await page.goto('/users');
  await page.getByRole('button', { name: 'Add Billing Staff' }).click(); await page.getByLabel('Name', { exact: true }).fill(name); await page.getByLabel('Username').fill(name); await page.getByLabel('First password').fill(first); await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('row', { name: new RegExp(name) })).toBeVisible();
  const p2 = await (await browser.newContext()).newPage(); await signIn(p2, name, first);
  await expect(p2).toHaveURL(/settings\/password$/); await p2.getByLabel('Current password').fill(first); await p2.getByLabel('New password', { exact: true }).fill(own); await p2.getByLabel('New password again').fill(own); await p2.getByRole('button', { name: 'Change password' }).click();
  await expect(p2).toHaveURL(/dashboard$/);
  for (const u of ['/settings', '/users', '/audit', '/suppliers']) { await p2.goto(u); await expect(p2).toHaveURL(/not-allowed$/); }
  expect((await p2.request.get('/settings/logo')).status()).toBe(403); await p2.goto('/customers'); await expect(p2.getByRole('button', { name: 'Add customer' })).toBeVisible();
  await page.getByRole('row', { name: new RegExp(name) }).getByRole('button', { name: 'Switch off' }).click(); await page.getByRole('dialog').getByRole('button', { name: 'Switch off' }).click(); await expect(page.getByRole('row', { name: new RegExp(name) })).toContainText('Switched off');
  await p2.goto('/customers'); await expect(p2).toHaveURL(/login/);
});
