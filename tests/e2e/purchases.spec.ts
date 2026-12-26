// Purchases, payments and expenses in the browser, on the shared dev database. Every run makes its own rows (unique names). Needs the seeded users.
import { expect as base, test, type Page } from '@playwright/test';

const expect = base.configure({ timeout: 20_000 }); // the dev server compiles a page on its first visit
test.describe.configure({ timeout: 180_000 });

const PW = { admin: process.env.SEED_ADMIN_PASSWORD!, staff: process.env.SEED_STAFF_PASSWORD! };
async function open(page: Page, who: 'admin' | 'staff', path: string) {
  await page.goto(`/login?next=${path}`);
  await page.getByLabel('Username or email').fill(who);
  await page.getByLabel('Password', { exact: true }).fill(PW[who]);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL((u) => u.pathname === path);
  await page.waitForLoadState('networkidle');
}
const dialog = (page: Page) => page.getByRole('dialog');
async function newSupplier(page: Page, name: string) {
  await page.getByRole('button', { name: 'New supplier' }).click();
  await dialog(page).getByLabel('Name').fill(name);
  await dialog(page).getByRole('button', { name: 'Add supplier' }).click();
  await expect(page.getByText(name)).toBeVisible();
}
async function addItem(page: Page) {
  const find = page.getByRole('combobox', { name: 'Scan or search a product' });
  await find.fill('a');
  await expect(page.getByRole('listbox').getByRole('option').first()).toBeVisible();
  await find.press('Enter');
}
const DETAIL = /\/purchases\/[0-9a-f-]{36}$/;

test('new supplier, purchase with part payment, then a return', async ({ page }) => {
  const errors: string[] = [], name = `Mills ${Date.now()}`;
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));
  await open(page, 'admin', '/purchases/new');
  await newSupplier(page, name);
  await addItem(page);
  await page.getByLabel(/^Quantity/).fill('10');
  await page.getByLabel(/^Price without GST/).fill('80');
  await page.getByLabel(/^GST %/).fill('18');
  await expect(page.getByText('₹944.00').first()).toBeVisible();
  await page.getByLabel("Total on the supplier's bill (₹)").fill('950');
  await page.getByRole('button', { name: 'Save purchase' }).click();
  await expect(page.getByText(/but the supplier's bill says ₹950.00/)).toBeVisible();
  await page.getByLabel("Total on the supplier's bill (₹)").fill('944');
  await page.getByLabel("Supplier's bill number").fill('B-1');
  await page.getByLabel('Payment').selectOption('PART');
  await page.getByLabel('Paid today (₹)').fill('900');
  await page.getByRole('button', { name: 'Save purchase' }).click();
  await expect(page).toHaveURL(DETAIL);
  await expect(page.getByText('Part paid')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Print labels for this purchase' })).toHaveAttribute('href', /\/products\?labels=[0-9a-f-]{36}:10$/);

  await page.getByRole('button', { name: 'Return to supplier' }).click();
  await dialog(page).getByLabel(/Up to 10/).fill('1');
  await expect(dialog(page).getByText('₹94.40', { exact: true })).toBeVisible();
  await expect(dialog(page).getByText('₹50.40 was paid for these goods')).toBeVisible();
  await dialog(page).getByLabel('Reason').fill('torn');
  await dialog(page).getByRole('button', { name: 'Save return' }).click();
  await expect(page.getByRole('link', { name: 'Print debit note' })).toBeVisible();
  await expect(page.getByText('1 returned')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Cancel purchase' })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('same bill number asks first; cancel with a reason; pay the supplier and cancel the payment', async ({ page }) => {
  const name = `Traders ${Date.now()}`;
  const enter = async () => {
    await addItem(page);
    await page.getByLabel(/^Price without GST/).fill('100');
    await page.getByLabel(/^GST %/).fill('0');
    await page.getByLabel("Supplier's bill number").fill('77');
    await page.getByRole('button', { name: 'Save purchase' }).click();
  };
  await open(page, 'admin', '/purchases/new');
  await newSupplier(page, name);
  await enter();
  await expect(page).toHaveURL(DETAIL);
  await page.goto('/purchases/new');
  await page.waitForLoadState('networkidle');
  await page.getByRole('combobox', { name: 'Find a supplier' }).fill(name);
  await page.getByRole('option', { name }).click();
  await enter();
  await expect(dialog(page).getByText(/already entered as PUR/)).toBeVisible();
  await dialog(page).getByRole('button', { name: 'Save it again' }).click();
  await expect(page).toHaveURL(DETAIL);
  await page.getByRole('button', { name: 'Cancel purchase' }).click();
  await dialog(page).getByLabel('Reason').fill('entered twice');
  await dialog(page).getByRole('button', { name: 'Cancel purchase' }).click();
  await expect(page.getByText(/^Cancelled on .*entered twice/)).toBeVisible();

  await page.goto('/payments/new?kind=SUPPLIER');
  await page.waitForLoadState('networkidle');
  await page.getByRole('combobox', { name: 'Find a supplier' }).fill(name);
  await page.getByRole('option', { name }).click();
  await page.getByLabel('Amount (₹)').fill('130');
  await expect(page.getByText('₹30.00 is not for a bill')).toBeVisible();
  await page.getByRole('button', { name: 'Save payment' }).click();
  await expect(page.getByText(`₹130.00 paid to ${name}`)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Print receipt' })).toHaveAttribute('href', /\/print\/receipt\/[0-9a-f-]{36}/);
  await page.goto('/payments');
  await page.waitForLoadState('networkidle');
  await page.getByRole('button', { name: `Cancel payment of ₹130.00, ${name}` }).click();
  await dialog(page).getByLabel('Reason').fill('typed twice');
  await dialog(page).getByRole('button', { name: 'Cancel payment' }).click();
  await expect(page.getByRole('row').filter({ hasText: name }).getByText('Cancelled')).toBeVisible();
});

test('expense: errors, save with a new category, cancel', async ({ page }) => {
  const name = `Tea ${Date.now()}`;
  await open(page, 'admin', '/expenses');
  await page.getByRole('button', { name: 'Add expense' }).click();
  await dialog(page).getByRole('button', { name: 'Save expense' }).click();
  await expect(dialog(page).getByText('Choose a category').first()).toBeVisible();
  await dialog(page).getByLabel('Category', { exact: true }).selectOption('+new');
  await dialog(page).getByLabel('New category').fill(name);
  await dialog(page).getByLabel('Amount paid (₹)').fill('45.50');
  await dialog(page).getByRole('button', { name: 'Save expense' }).click();
  await page.getByRole('button', { name: `Cancel ${name} of ₹45.50` }).click();
  await dialog(page).getByLabel('Reason').fill('mistake');
  await dialog(page).getByRole('button', { name: 'Cancel expense' }).click();
  await expect(page.getByRole('row').filter({ hasText: name }).getByText('Cancelled')).toBeVisible();
});

test('Billing Staff: customer money only', async ({ page }) => {
  await open(page, 'staff', '/payments');
  await expect(page.getByRole('link', { name: 'Receive money' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Pay a supplier' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'We owe suppliers' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Cancel/ })).toHaveCount(0);
  for (const path of ['/purchases', '/purchases/new', '/expenses', '/payments/outstanding?kind=SUPPLIER', '/payments/new?kind=SUPPLIER']) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/not-allowed$/);
  }
});

test('@phone purchase, payment and expense screens fit a phone', async ({ page }) => {
  await open(page, 'admin', '/purchases/new');
  await addItem(page);
  await expect(page.getByLabel(/^Quantity/)).toBeVisible();
  // also inside the lists: the amount must be in view (the ages of what is owed may scroll, the total comes first there)
  const fits = () => page.evaluate(() => [document.querySelector('main')!, document.documentElement, ...[...document.querySelectorAll('main table:not([aria-label*=" owe "])')].map((t) => t.parentElement!)].every((e) => e.scrollWidth <= e.clientWidth));
  expect(await fits()).toBe(true);
  for (const path of ['/purchases', '/payments', '/payments/new', '/payments/outstanding', '/expenses']) {
    await page.goto(path); await expect(page.locator('main h1')).toBeVisible();
    expect(await fits(), path).toBe(true);
  }
  await page.goto('/purchases');
  await page.locator('a[href^="/purchases/"]:not([href$="/new"])').first().click();
  await expect(page).toHaveURL(DETAIL);
  expect(await fits(), 'one purchase').toBe(true);
  await page.goto('/payments/outstanding?kind=SUPPLIER');
  await page.getByRole('link', { name: 'Pay', exact: true }).first().click();
  await expect(page.getByRole('table', { name: 'Unpaid bills' })).toBeVisible();
  expect(await fits(), 'payment with bills').toBe(true);
});
