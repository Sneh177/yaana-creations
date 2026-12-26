// Shared by the newer browser tests: sign in, make a product, scan. The browser-test database (yaana_e2e, see playwright.config.ts) is shared: every run makes its own rows.
import { randomInt, randomUUID } from 'node:crypto';
import { expect as base, type Page } from '@playwright/test';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../../src/generated/prisma/client';

export const expect = base.configure({ timeout: 20_000 }); // the dev server compiles a page on its first visit
export const PW = { admin: process.env.SEED_ADMIN_PASSWORD!, staff: process.env.SEED_STAFF_PASSWORD! };
export const connect = () => new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });
export const ean = (body: string) => body + ((10 - ([...body].reduce((t, d, i) => t + Number(d) * (i % 2 ? 3 : 1), 0) % 10)) % 10);
export const newCode = () => ean(`97${String(randomInt(1e10)).padStart(10, '0')}`);

export async function signIn(page: Page, username: string, password: string, path: string) {
  await page.context().route('https://*.whatsapp.com/**', (r) => r.abort()); await page.context().route('https://wa.me/**', (r) => r.abort()); // a finished bill opens WhatsApp
  await page.goto(`/login?next=${encodeURIComponent(path)}`);
  await page.getByLabel('Username or email').fill(username);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL((u) => u.pathname === path.split('?')[0]);
  await page.waitForLoadState('networkidle');
}
export const open = (page: Page, who: 'admin' | 'staff', path = '/pos') => signIn(page, who, PW[who], path);
/** No stock and no cost: finishing a bill asks the stock question, and the stock value of the dev shop does not change. */
export async function product(db: PrismaClient, price: number, name = 'E2E Shirt') {
  const user = await db.user.findUniqueOrThrow({ where: { username: 'admin' } }), id = randomUUID(), barcode = newCode(), full = `${name} ${id.slice(0, 6)}`;
  await db.product.create({ data: { id, businessId: user.businessId, name: full, barcode, salePrice: price } });
  return { id, name: full, barcode };
}
export const search = (page: Page) => page.getByRole('combobox', { name: 'Scan or search a product' });
export const items = (page: Page) => page.getByRole('list', { name: 'Items on this bill' });
/** A scanner types into whatever has the cursor, a key every 8 ms, and presses Enter. The times are given, so a busy computer cannot make it look like a person. */
export async function scanner(page: Page, code: string) {
  const cdp = await page.context().newCDPSession(page), start = Date.now() / 1000;
  await Promise.all([...code, 'Enter'].flatMap((k, i) => {
    const enter = k === 'Enter', key = { key: k, code: enter ? 'Enter' : /\d/.test(k) ? `Digit${k}` : '', windowsVirtualKeyCode: enter ? 13 : k.toUpperCase().charCodeAt(0), timestamp: start + i * 0.008 };
    return [cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', text: enter ? '\r' : k, ...key }), cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', ...key })];
  }));
  await cdp.detach();
}
export const scan = async (page: Page, code: string) => { await expect(search(page)).toBeFocused(); await scanner(page, code); };
export const dialog = (page: Page) => page.getByRole('dialog');
