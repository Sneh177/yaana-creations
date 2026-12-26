// Browser checks of the Phase 5 foundation against the browser-test database (sample users from prisma/seed.ts).
import { expect as base, test, type Page } from '@playwright/test';

const expect = base.configure({ timeout: 20_000 }); // the dev server compiles a page on its first visit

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
    await expect(page).toHaveURL('http://localhost:3100/dashboard');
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

test('Admin sees every module; sign out ends the session', async ({ page, context }) => {
  const errors = watchErrors(page);
  await signIn(page, ADMIN);
  await expect(page).toHaveURL(/\/dashboard$/);
  const nav = page.getByRole('navigation', { name: 'Main navigation' });
  for (const name of ['Billing', 'Dashboard', 'Products', 'Purchases', 'Suppliers', 'Expenses', 'Settings', 'Users']) {
    await expect(nav.getByRole('link', { name })).toBeVisible();
  }
  await page.goto('/settings');
  await expect(page.locator('main').getByRole('link', { name: 'Shop' })).toBeVisible();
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
  // the Admin-only API refuses too; a valid Origin, so this 403 comes from the permission check, not the origin check (H3)
  const r = await page.request.post('/api/admin/smoke-test', { headers: { origin: new URL(page.url()).origin } });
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

test('health check is public and does not touch the database (H4)', async ({ request }) => {
  const r = await request.get('/api/health');
  expect(r.status()).toBe(200);
  expect(await r.json()).toEqual({ ok: true, app: 'up' });
});

test('Admin self-test: only from our own pages (H3); signed-out API calls get 401 (L13)', async ({ page, request }) => {
  expect((await request.post('/api/admin/smoke-test')).status()).toBe(401);
  await signIn(page, ADMIN);
  await expect(page).toHaveURL(/\/dashboard$/);
  const origin = new URL(page.url()).origin;
  for (const headers of [{ origin: 'https://evil.example' }, { origin: 'null' }, {}] as Record<string, string>[]) {
    expect((await page.request.post('/api/admin/smoke-test', { headers })).status()).toBe(403);
  }
  const ok = await page.request.post('/api/admin/smoke-test', { headers: { origin } });
  expect(ok.status()).toBe(200);
  expect((await ok.json()).ok).toBe(true);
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

test('first-Admin setup and recovery pages are 404 while their codes are unset (H9)', async ({ request }) => {
  // the local dev server runs without SETUP_TOKEN / ADMIN_RECOVERY_TOKEN; a code in the URL changes nothing
  for (const path of ['/setup', '/recover', '/setup?token=' + 'x'.repeat(40)]) {
    expect((await request.get(path)).status(), path).toBe(404);
  }
});

test('@phone menu: Esc closes it and focus returns to the menu button; Tab stays inside (H8)', async ({ page }) => {
  await signIn(page, ADMIN);
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.waitForLoadState('networkidle');
  const open = page.getByRole('button', { name: 'Open menu' });
  await open.click();
  const menu = page.getByRole('dialog', { name: 'Menu' });
  await expect(menu).toBeVisible();
  // focus is either inside the menu or has left the page for the browser's own toolbar (body); never the page behind
  let inside = 0;
  for (let i = 0; i < 25; i++) {
    await page.keyboard.press('Tab');
    const where = await page.evaluate(() => (document.activeElement?.closest('dialog[open]') ? 'menu' : document.activeElement === document.body ? 'browser' : document.activeElement?.outerHTML.slice(0, 80)));
    expect(['menu', 'browser']).toContain(where);
    if (where === 'menu') inside++;
  }
  expect(inside).toBeGreaterThan(10);
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(open).toBeFocused();
});

test('@phone inputs are 16 px (no zoom on focus) and touch targets are at least 40 px (H8)', async ({ page }) => {
  await page.goto('/login');
  const px = (sel: string, prop: string) => page.locator(sel).evaluate((el, p) => parseFloat(getComputedStyle(el).getPropertyValue(p)), prop);
  expect(await px('#identifier', 'font-size')).toBeGreaterThanOrEqual(16);
  expect(await px('#password', 'font-size')).toBeGreaterThanOrEqual(16);
  for (const name of ['Show password', 'Sign in']) {
    const box = await page.getByRole('button', { name }).boundingBox();
    expect(box!.height, name).toBeGreaterThanOrEqual(40);
    expect(box!.width, name).toBeGreaterThanOrEqual(40);
  }
  await signIn(page, ADMIN);
  await expect(page).toHaveURL(/\/dashboard$/);
  const menuBox = await page.getByRole('button', { name: 'Open menu' }).boundingBox();
  expect(menuBox!.height).toBeGreaterThanOrEqual(40);
});

