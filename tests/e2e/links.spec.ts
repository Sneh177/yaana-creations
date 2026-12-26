// Joins the modules: opens every kind of page a person can reach by link, and checks that it loads,
// logs no error, and does not scroll sideways on a phone. Only reads: it follows links and never presses a button.
import { expect, test, type Page } from '@playwright/test';

test.setTimeout(420_000); // the dev server compiles each page on first visit

const kind = (u: URL) => u.pathname.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, ':id').replace(/^\/share\/[^/]+/, '/share/:token') + '?' + [...new Set(u.searchParams.keys())].sort().join('&');
const FILES = /\/excel$|\/pdf$|^\/api\/|\/logo$/;

async function signIn(page: Page, user: string, pw: string) {
  await page.goto('/login');
  await page.getByLabel('Username or email').fill(user);
  await page.getByLabel('Password', { exact: true }).fill(pw);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.waitForURL((u) => u.pathname !== '/login', { timeout: 60_000 });
}

async function crawl(page: Page, extra: string[]) {
  const problems: string[] = [], seen = new Map<string, Set<string>>(), base = new URL(page.url()).origin;
  const queue = [new URL(page.url()).pathname, ...extra];
  let here = '';
  page.on('console', (m) => { if (m.type() === 'error') problems.push(`${here}: console: ${m.text().slice(0, 200)}`); });
  page.on('pageerror', (e) => problems.push(`${here}: ${e.message.slice(0, 200)}`));
  while (queue.length) {
    const url = new URL(queue.shift()!, base), k = kind(url);
    const done = seen.get(k) ?? new Set();
    // up to three records of a kind: one bill may be cancelled and have no return link
    if (done.has(url.pathname) || done.size >= (k.includes(':id') ? 3 : 1)) continue;
    seen.set(k, done.add(url.pathname)); here = url.pathname + url.search;
    if (FILES.test(url.pathname)) {
      const r = await page.request.get(url.href, { timeout: 60_000 });
      if (!r.ok()) problems.push(`${here}: ${r.status()}`);
      continue;
    }
    await page.setViewportSize({ width: 1440, height: 900 });
    const r = await page.goto(url.href, { timeout: 60_000 });
    if (!r?.ok()) problems.push(`${here}: ${r?.status()}`);
    if (page.url().includes('/not-allowed')) problems.push(`${here}: a link to a page this person may not open`);
    queue.push(...await page.locator('a[href]').evaluateAll((as) => as.map((a) => (a as HTMLAnchorElement).href)).then((l) => l.filter((h) => h.startsWith(base + '/'))));
    if (url.pathname.startsWith('/print/') || url.pathname.endsWith('/statement')) continue; // paper layouts
    await page.setViewportSize({ width: 390, height: 844 });
    const over = await page.evaluate(() => Math.max(document.documentElement.scrollWidth - innerWidth, ...[...document.querySelectorAll('main')].map((m) => m.scrollWidth - m.clientWidth)));
    if (over > 1) problems.push(`${here}: ${over}px too wide on a phone`);
  }
  return { problems, seen: [...seen.keys()].sort() };
}

test('Admin: every linked page opens', async ({ page }) => {
  await signIn(page, 'admin', process.env.SEED_ADMIN_PASSWORD!);
  const { problems, seen } = await crawl(page, []);
  console.log(`${seen.length} kinds of address:\n${seen.join('\n')}`);
  expect(problems).toEqual([]);
  for (const p of ['/pos?', '/invoices/:id?', '/invoices/:id/return?', '/print/invoice/:id?', '/purchases/:id?', '/customers/:id?', '/suppliers/:id?', '/stock/:id?', '/reports?', '/audit?', '/users?']) {
    expect(seen.some((s) => s.startsWith(p)), `${p} is reachable by link`).toBe(true);
  }
});

test('Billing Staff: every linked page opens, Admin pages stay closed', async ({ page }) => {
  await signIn(page, 'staff', process.env.SEED_STAFF_PASSWORD!);
  const { problems, seen } = await crawl(page, []);
  console.log(`${seen.length} kinds of address:\n${seen.join('\n')}`);
  expect(problems).toEqual([]);
  await page.setViewportSize({ width: 1440, height: 900 });
  for (const p of ['/purchases', '/purchases/new', '/suppliers', '/expenses', '/settings', '/users', '/audit', '/reports/profit-loss']) {
    const r = await page.goto(p);
    expect(page.url().includes('/not-allowed') || r?.status() === 404, `${p} is closed to staff`).toBe(true);
  }
});
