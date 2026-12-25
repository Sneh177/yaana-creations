// Browser checks of the Phase 5 foundation against the local dev database (sample users from prisma/seed.ts).
import { expect, test, type Page } from '@playwright/test';

const ADMIN = { user: 'admin', pw: process.env.SEED_ADMIN_PASSWORD! };
const STAFF = { user: 'staff', pw: process.env.SEED_STAFF_PASSWORD! };

function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
}
async function signIn(page: Page, who: { user: string; pw: string }) {
  await page.goto('/login');
  await page.getByLabel('Username or email').fill(who.user);
  await page.getByLabel('Password', { exact: true }).fill(who.pw);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

test('signed-out visitors are sent to sign in, and come back to the page they wanted', async ({ page }) => {
  await page.goto('/products');
  await expect(page).toHaveURL(/\/login\?next=%2Fproducts/);
  await page.getByLabel('Username or email').fill(ADMIN.user);
  await page.getByLabel('Password', { exact: true }).fill(ADMIN.pw);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL(/\/products$/);
});

test('a crafted "next" link cannot send the user to another site after sign-in', async ({ page }) => {
  for (const bad of ['/%5Cevil.example', '/%09/evil.example', '/.//evil.example']) {
    await page.context().clearCookies();
    await page.goto(`/login?next=${bad}`);
    await page.getByLabel('Username or email').fill(ADMIN.user);
    await page.getByLabel('Password', { exact: true }).fill(ADMIN.pw);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page).toHaveURL('http://localhost:3000/dashboard');
  }
});

test('wrong password shows one plain message and keeps the username', async ({ page }) => {
  await page.goto('/login');
  await page.getByLabel('Username or email').fill('staff');
  await page.getByLabel('Password', { exact: true }).fill('not-the-password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert').filter({ hasText: /\S/ })).toHaveText('Wrong username or password.');
  await expect(page.getByLabel('Username or email')).toHaveValue('staff');
  await expect(page.getByLabel('Password', { exact: true })).toHaveValue('');
});

test('Admin sees every module and the system panel; sign out ends the session', async ({ page, context }) => {
  const errors = watchErrors(page);
  await signIn(page, ADMIN);
  await expect(page).toHaveURL(/\/dashboard$/);
  const nav = page.getByRole('navigation', { name: 'Main navigation' });
  for (const name of ['Billing', 'Dashboard', 'Products', 'Purchases', 'Suppliers', 'Expenses', 'Settings', 'Users']) {
    await expect(nav.getByRole('link', { name })).toBeVisible();
  }
  await expect(page.getByText('Connected')).toBeVisible();
  await page.goto('/settings');
  await expect(page.getByText('Settings is built in Phase 6')).toBeVisible();
  const cookie = (await context.cookies()).find((c) => c.name === 'yc_session');
  expect(cookie?.httpOnly).toBe(true);
  expect(cookie?.sameSite).toBe('Lax');

  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.goto('/dashboard');
  await expect(page).toHaveURL(/\/login/);
  expect(errors).toEqual([]);
});

test('Billing Staff starts on Billing, sees no Admin modules and is refused Admin pages on the server', async ({ page, request }) => {
  await signIn(page, STAFF);
  await expect(page).toHaveURL(/\/pos$/);
  const nav = page.getByRole('navigation', { name: 'Main navigation' });
  await expect(nav.getByRole('link', { name: 'Billing' })).toBeVisible();
  for (const name of ['Purchases', 'Suppliers', 'Expenses', 'Settings', 'Users']) await expect(nav.getByRole('link', { name })).toHaveCount(0);
  for (const path of ['/settings', '/users', '/purchases', '/expenses']) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/not-allowed$/);
  }
  // the Admin-only API refuses too
  const r = await page.request.post('/api/admin/smoke-test');
  expect(r.status()).toBe(403);
  void request;
});

test('F1 opens Billing, and the sidebar folds to icons there', async ({ page }) => {
  await signIn(page, ADMIN);
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.waitForLoadState('networkidle'); // shortcut listener attaches once the page is interactive
  await page.keyboard.press('F1');
  await expect(page).toHaveURL(/\/pos$/);
  await expect(page.getByRole('img', { name: 'Yaana Creations' })).toHaveCount(0); // full logo replaced by the symbol
});

test('health check is public and reports the database', async ({ request }) => {
  const r = await request.get('/api/health');
  expect(r.status()).toBe(200);
  expect(await r.json()).toMatchObject({ ok: true, db: 'up' });
});

test('security headers are sent', async ({ request }) => {
  const r = await request.get('/login');
  const h = r.headers();
  expect(h['x-frame-options']).toBe('DENY');
  expect(h['x-content-type-options']).toBe('nosniff');
  expect(h['content-security-policy']).toContain("frame-ancestors 'none'");
  expect(h['x-powered-by']).toBeUndefined();
});

test('@phone menu opens as a drawer and navigates', async ({ page }) => {
  await signIn(page, ADMIN);
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.getByRole('button', { name: 'Open menu' }).click();
  await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Customers' }).click();
  await expect(page).toHaveURL(/\/customers$/);
  await expect(page.getByRole('button', { name: 'Open menu' })).toBeVisible();
});
