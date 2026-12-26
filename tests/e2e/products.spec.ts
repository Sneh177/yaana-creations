// Product and stock screens on the shared development database. Every run adds its own products, named with RUN.
// Needs the seeded users (npm run db:seed).
import { readXlsx } from '../xlsx';
import { readFileSync } from 'node:fs';
import { expect as base, test, type Page } from '@playwright/test';

const expect = base.configure({ timeout: 20_000 }); // the development server compiles pages on first use
test.use({ trace: 'off' }); // Playwright loses trace files of a page closed in beforeAll and then fails the run
const PW = { admin: process.env.SEED_ADMIN_PASSWORD!, staff: process.env.SEED_STAFF_PASSWORD! };

async function open(page: Page, who: 'admin' | 'staff', path: string) {
  await page.goto(`/login?next=${path}`);
  await page.getByLabel('Username or email').fill(who);
  await page.getByLabel('Password', { exact: true }).fill(PW[who]);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).toHaveURL((u) => u.pathname === path, { timeout: 30_000 }); // a dev server may still be compiling; not /login?next=…
  await page.waitForLoadState('networkidle');
}
const row = (page: Page, name: string) => page.getByRole('row').filter({ hasText: name });
const drawer = (page: Page) => page.getByRole('dialog');
const find = async (page: Page, text: string) => { await page.getByLabel('Search products').fill(text); await expect(page).toHaveURL((u) => u.searchParams.get('q') === text); };

const RUN = `T${Date.now().toString(36).toUpperCase()}`, n = (name: string) => `${name} ${RUN}`;
const SOAP = n('Soap'), RICE = n('Rice'), ROPE = n('Rope'), NUTS = n('Nuts'), PENS = n('Pens');
const ean = (body: string) => body + ((10 - ([...body].reverse().reduce((t, d, i) => t + Number(d) * (i % 2 ? 1 : 3), 0) % 10)) % 10);
const seed = String(Date.now()).slice(-9), code = (i: number) => ean(`89${seed}${i}`), UNKNOWN = ean(`88${seed}9`);

test.beforeAll(async ({ browser }) => { // the fixtures go in through the real import
  const page = await browser.newPage();
  await open(page, 'admin', '/products');
  await page.getByRole('button', { name: 'Import' }).click();
  const rows = [['Name', 'Category', 'Unit', 'Barcode', 'SKU', 'GST %', 'Purchase price', 'Selling price', 'MRP', 'Opening stock', 'Low-stock level'],
    [SOAP, RUN, 'PACK', code(1), `S1-${RUN}`, 5, 132, 180, 192, 34, 10], [RICE, RUN, 'PCS', code(2), `S2-${RUN}`, 5, 536.25, 649, 699, 42, 10], [ROPE, RUN, 'MTR', '', '', 5, 9, 15, '', 86.5, 25],
    [NUTS, RUN, 'KG', '', '', 5, '', 140, '', '', 5], [PENS, RUN, 'BOX', code(3), `S3-${RUN}`, 0, 96, 140, 160, 3, 4]];
  await page.getByLabel('CSV file').setInputFiles({ name: 'p.csv', mimeType: 'text/csv', buffer: Buffer.from(rows.map((r) => r.join(',')).join('\n')) });
  await page.getByRole('button', { name: 'Add 5 products' }).click();
  await expect(page.getByText('5 products added')).toBeVisible();
  await page.close();
});

test('Admin adds a product: errors, margin, MRP warning, generated barcode', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));
  await open(page, 'admin', '/products');
  await find(page, RUN);
  await page.getByRole('button', { name: 'Add product' }).click();
  const d = drawer(page);
  await d.getByRole('button', { name: 'Save product' }).click();
  await expect(d.getByText('Enter the product name')).toBeVisible();
  await expect(d.getByLabel('Product name')).toBeFocused();

  await d.getByLabel('Product name').fill(n('Mug'));
  await d.getByLabel('Selling price (₹)').fill('118');
  await d.getByLabel('GST rate').selectOption('0');
  await expect(d.getByTestId('margin')).toContainText('Add a purchase price to see profit');
  await d.getByLabel('Purchase price (₹)').fill('80');
  await expect(d.getByTestId('margin')).toContainText('you make ₹38.00 (32.2%)');
  await d.getByLabel('MRP (₹)').fill('110');
  await expect(d.getByTestId('margin')).toContainText('more than the MRP');
  await d.getByLabel('MRP (₹)').fill('');
  await d.getByRole('button', { name: 'Generate' }).click();
  await expect(d.getByLabel('Barcode', { exact: false }).first()).toHaveValue(/^2\d{12}$/);
  await expect(d.getByRole('img', { name: /^Barcode 2/ })).toBeVisible();
  await d.getByLabel('Opening stock').fill('3');
  await d.getByRole('button', { name: 'Save product' }).click();
  await expect(row(page, n('Mug'))).toContainText('Low stock');
  await expect(row(page, n('Mug'))).toContainText('₹118.00');
  await page.reload();
  await page.getByRole('button', { name: `Edit ${n('Mug')}` }).click(); // really saved
  await d.getByLabel('SKU / item code').fill(`s1-${RUN}`);
  await d.getByRole('button', { name: 'Save product' }).click();
  await expect(d.getByText(`${SOAP} already uses this SKU`)).toBeVisible();
  expect(errors).toEqual([]);
});

test('Labels are printed from the product window, always with the saved price', async ({ page }) => {
  await open(page, 'admin', '/products');
  const d = drawer(page), CUP = n('Cup');
  await page.getByRole('button', { name: 'Add product' }).click();
  await expect(d.getByRole('button', { name: /print labels/i })).toHaveCount(0); // no barcode yet
  await d.getByLabel('Product name').fill(CUP);
  await d.getByLabel('Purchase price (₹)').fill('40');
  await d.getByLabel('Opening stock').fill('3');
  await d.getByRole('button', { name: 'Generate' }).click();
  await d.getByRole('button', { name: 'Save and print labels' }).click();
  await expect(d.getByText('Enter the selling price')).toBeVisible(); // a mistake keeps the window open
  await d.getByLabel('Selling price (₹)').fill('90');
  await d.getByRole('button', { name: 'Save and print labels' }).click();
  await expect(d.getByLabel(`Labels for ${CUP}`)).toHaveValue('3'); // one per piece
  await d.getByRole('button', { name: 'Close' }).last().click();
  await page.getByRole('button', { name: `Edit ${CUP}` }).click();
  await expect(d.getByRole('button', { name: 'Print labels', exact: true })).toBeVisible();
  await d.getByLabel('Selling price (₹)').fill('95');
  await d.getByRole('button', { name: 'Save and print labels' }).click();
  await expect(d.getByRole('button', { name: 'Print 3 labels' })).toBeEnabled();
  await expect(page.frameLocator('iframe[title="Label preview"]').getByText('₹95.00').first()).toBeVisible();
  await expect(page.getByText('Print new labels?')).toHaveCount(0);
  await d.getByRole('button', { name: 'Close' }).last().click();
  await page.getByRole('button', { name: `Edit ${CUP}` }).click();
  await d.getByRole('button', { name: 'Print labels', exact: true }).click();
  await expect(d.getByLabel(`Labels for ${CUP}`)).toBeVisible();
});

test('Price ₹0 is confirmed, and unsaved changes are not lost by accident', async ({ page }) => {
  await open(page, 'admin', '/products');
  await find(page, RUN);
  await page.getByRole('button', { name: `Edit ${SOAP}` }).click();
  const d = drawer(page);
  await expect(d.getByLabel('Unit')).toBeDisabled();
  await expect(d.getByLabel('Stock in hand')).toBeDisabled();
  await d.getByLabel('Selling price (₹)').fill('0');
  await d.getByRole('button', { name: 'Save product' }).click();
  await expect(d.getByText('Save with price ₹0?')).toBeVisible();
  await d.getByRole('button', { name: 'Change price' }).click();
  await page.keyboard.press('Escape');
  await expect(d.getByText('Close without saving your changes?')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(d).toHaveCount(1);
  await d.getByRole('button', { name: 'Keep editing' }).click();
  await d.getByLabel('Selling price (₹)').fill('190');
  await d.getByRole('button', { name: 'Save product' }).click();
  await expect(d).toHaveCount(0);
  await expect(page.getByText('show the old price. Print new labels?')).toBeVisible();
});

test('A scanner in any box never saves the form, and repeated Esc never loses edits', async ({ page }) => {
  await open(page, 'admin', '/products');
  await find(page, RUN);
  const d = drawer(page), edit = page.getByRole('button', { name: `Edit ${SOAP}` });
  await edit.click();
  await expect(d.getByLabel('Product name')).toBeFocused();
  await page.keyboard.type(code(1));
  await page.keyboard.press('Enter');
  await expect(d.getByLabel('Product name')).toHaveValue(new RegExp(code(1))); // still open, nothing saved
  await d.getByRole('button', { name: 'Cancel' }).click();
  for (let i = 0; i < 4; i++) await page.keyboard.press('Escape');
  await expect(d).toBeVisible();
  await d.getByRole('button', { name: 'Discard changes' }).click();
  await expect(d).toHaveCount(0);
  await expect(edit).toBeFocused();
  await expect(row(page, SOAP)).toBeVisible();
});

test('The new-labels reminder covers every changed price, and only those', async ({ page }) => {
  await open(page, 'admin', '/products');
  await find(page, RUN);
  const change = async (name: string, label: string, value: string) => {
    await page.getByRole('button', { name: `Edit ${name}` }).click();
    const box = drawer(page).getByLabel(label);
    if (label === 'GST rate') await box.selectOption(value); else await box.fill(value);
    await drawer(page).getByRole('button', { name: 'Save product' }).click();
    await expect(drawer(page)).toHaveCount(0);
  };
  await change(SOAP, 'SKU / item code', `S9-${RUN}`);
  await expect(page.getByText('Print new labels?')).toHaveCount(0);
  await change(SOAP, 'Selling price (₹)', '185');
  await change(RICE, 'Selling price (₹)', '655');
  await change(PENS, 'HSN code', '9608');
  await expect(page.getByText(`Labels on the shelf for ${SOAP}, ${RICE} show the old price.`)).toBeVisible();
});

test('Search, filters, categories and barcode scanner', async ({ page }) => {
  await open(page, 'admin', '/products');
  const search = page.getByLabel('Search products');
  await search.fill(`${RUN} rice`);
  await expect(page.getByRole('row')).toHaveCount(2);
  await find(page, RUN);
  await page.getByLabel('Show').selectOption('nocost');
  await expect(row(page, NUTS)).toContainText('No cost');
  await expect(page.getByRole('row')).toHaveCount(2);
  await page.getByLabel('Show').selectOption('active');
  await search.fill('');
  await page.getByRole('button', { name: new RegExp(`^${RUN}`) }).click();
  await expect(row(page, PENS)).toBeVisible();
  await expect(page).toHaveURL(/\?category=[^&]+$/); // the address follows a moment after the click
  await page.reload(); // the filters are in the address
  await expect(row(page, PENS)).toBeVisible();

  // a USB scanner types the digits and presses Enter
  await search.pressSequentially(UNKNOWN);
  await page.keyboard.press('Enter');
  await expect(page.getByText(`No product has barcode ${UNKNOWN}.`)).toBeVisible();
  await page.keyboard.type(code(2)); // replaces the last scan
  await page.keyboard.press('Enter');
  await expect(drawer(page).getByLabel('Product name')).toHaveValue(RICE);
  await drawer(page).getByRole('button', { name: 'Cancel' }).click();
  await expect(search).toBeFocused(); // ready for the next scan, with no click
  await page.keyboard.type(UNKNOWN);
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Add as new product' }).click();
  const box = drawer(page).locator('#p-barcode');
  await expect(box).toHaveValue(UNKNOWN);
  await box.press('Enter'); // must not submit the form
  await expect(drawer(page).getByText('Enter the product name')).toHaveCount(0);
  await expect(drawer(page).getByLabel('SKU / item code')).toBeFocused();
});

test('Links from other screens: ?new= fills the barcode, ?labels= opens the label window', async ({ page }) => {
  await open(page, 'admin', '/products');
  await page.goto(`/products?new=${UNKNOWN}`);
  await expect(drawer(page).locator('#p-barcode')).toHaveValue(UNKNOWN);
  await drawer(page).getByRole('button', { name: 'Cancel' }).click();
  await page.goto(`/stock?q=${RUN}`);
  const id = (await page.getByRole('link', { name: `Stock history of ${SOAP}` }).getAttribute('href'))!.split('/').pop();
  expect((await page.goto(`/products?labels=${id}:7,not-an-id:3`))!.status()).toBe(200); // it was a 500: the label window read the screen width on the server
  await expect(drawer(page).getByLabel(`Labels for ${SOAP}`)).toHaveValue('7');
  await drawer(page).getByText('Close', { exact: true }).click();
  await expect(page).toHaveURL(/\/products$/);
});

test('Label preview counts, prints and leaves out products without a barcode', async ({ page }) => {
  await open(page, 'admin', '/products');
  await find(page, RUN);
  await page.getByRole('button', { name: 'Labels', exact: true }).click();
  await expect(page.getByText('Tick the products you want labels for first.')).toBeVisible();
  await page.getByLabel(`Select ${SOAP}`).check();
  await page.getByLabel(`Select ${ROPE}`).check();
  await page.getByRole('button', { name: 'Labels (2)' }).click();
  const d = drawer(page), sheet = page.frameLocator('iframe[title="Label preview"]');
  await expect(d.getByText(`it has no barcode yet: ${ROPE}`)).toBeVisible();
  await d.getByLabel(`Labels for ${SOAP}`).fill('66');
  await expect(sheet.locator('.label')).toHaveCount(66);
  await expect(sheet.locator('section')).toHaveCount(2);
  await expect(sheet.locator('.label').first()).toContainText('MRP ₹192.00');
  await d.getByLabel(`Labels for ${SOAP}`).fill('1.5');
  await expect(d.getByRole('button', { name: /^Print/ })).toBeDisabled();
  await d.getByLabel(`Labels for ${SOAP}`).fill('2');
  await d.getByLabel('Label size').selectOption('ROLL_50x25');
  await expect(sheet.locator('.label').first()).toContainText('Price ₹');
  await expect(sheet.locator('section')).toHaveCount(2);
  await page.evaluate(() => { const w = document.querySelector('iframe')!.contentWindow!; w.print = () => { document.title = 'printed'; }; });
  await d.getByRole('button', { name: 'Print 2 labels' }).click();
  await expect(page).toHaveTitle('printed');
});

test('Long prices are printed in full on every label size', async ({ page }) => {
  await open(page, 'admin', '/products');
  await find(page, RUN);
  await page.getByRole('button', { name: `Edit ${SOAP}` }).click();
  await drawer(page).getByLabel('MRP (₹)').fill('999999999');
  await drawer(page).getByLabel('Selling price (₹)').fill('999999998.99');
  await drawer(page).getByRole('button', { name: 'Save product' }).click();
  await page.getByRole('button', { name: 'Print labels', exact: true }).click();
  for (const size of ['A4_65', 'A4_24', 'ROLL_50x25', 'ROLL_38x25']) {
    await drawer(page).getByLabel('Label size').selectOption(size);
    const label = page.frameLocator('iframe[title="Label preview"]').locator('.label').first();
    await expect(label).toContainText('Price ₹99,99,99,998.99');
    expect(await label.evaluate((e) => [...e.querySelectorAll('.price')].every((p) => p.scrollWidth <= p.clientWidth) && e.scrollHeight <= e.clientHeight + 1), size).toBe(true);
  }
});

test('CSV import reports mistakes and adds good rows; export downloads', async ({ page }) => {
  await open(page, 'admin', '/products');
  await find(page, RUN);
  await page.getByRole('button', { name: 'Import' }).click();
  const file = (text: string | Buffer, name = 'p.csv') => page.getByLabel('CSV file').setInputFiles({ name, mimeType: 'text/csv', buffer: Buffer.from(text) });
  await file('x', 'p.xlsx');
  await expect(page.getByText('This is an Excel workbook.')).toBeVisible();
  await file(Buffer.from([0x4e, 0xff, 0xfe, 0xe9]));
  await expect(page.getByText('This file could not be read.')).toBeVisible();
  await page.getByLabel('CSV file').dispatchEvent('cancel', { bubbles: true }); // file window closed without choosing
  await expect(page.getByRole('dialog')).toBeVisible();
  await file(`Name,Selling price,GST %\nચા ${RUN},50,5\nNo price,,5\n`);
  await expect(page.getByText('1 product is ready to add.')).toBeVisible();
  await expect(page.getByRole('row').filter({ hasText: 'No price' })).toContainText('Enter the selling price');
  await page.getByRole('button', { name: 'Add 1 product' }).click();
  await expect(page.getByText('1 product added')).toBeVisible();
  await page.getByLabel('Search products').fill(`ચા ${RUN}`);
  await expect(row(page, `ચા ${RUN}`)).toContainText('₹50.00');
  const [d] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export' }).click()]);
  expect(d.suggestedFilename()).toBe('products.xlsx'); expect(readXlsx(readFileSync(await d.path())).at(-1)![0]).toBe(`ચા ${RUN}`);
});

test('Stock: urgent first, scan, adjust, and the history shows it', async ({ page }) => {
  await open(page, 'admin', '/stock');
  const box = page.getByLabel('Search stock');
  await box.fill(RUN);
  await expect(page.getByRole('row').nth(1)).toContainText(NUTS); // out of stock comes first
  await expect(page.getByText('Stock value at cost')).toBeVisible();
  await box.fill(code(2)); await box.press('Enter');
  await page.keyboard.type(code(1)); // the second scan replaces the first
  await expect(page.getByRole('row').nth(1)).toContainText(SOAP);
  await page.getByRole('button', { name: `Adjust stock of ${SOAP}` }).click();
  const d = drawer(page);
  await d.getByLabel('Reason').selectOption('DAMAGED');
  await d.getByLabel('Quantity (PACK)').fill('999');
  await d.getByRole('button', { name: 'Save' }).click();
  await expect(d.getByText('Only 34 PACK in stock')).toBeVisible();
  await d.getByLabel('Quantity (PACK)').fill('4');
  await expect(d.getByText('Stock after saving: 30 PACK')).toBeVisible();
  await d.getByLabel('Note').fill('Torn pack');
  await d.getByRole('button', { name: 'Save' }).click();
  await expect(row(page, SOAP)).toContainText('30 PACK');
  await page.getByRole('link', { name: `Stock history of ${SOAP}` }).click();
  await expect(page.getByRole('row').nth(1)).toContainText('Damaged: Torn pack');
  await expect(page.getByRole('row').nth(1)).toContainText('−₹528.00');
  await expect(page.getByRole('row').nth(2)).toContainText('Opening stock');
});

test('Billing Staff see prices and labels but never receive cost, and cannot edit', async ({ page }) => {
  await open(page, 'staff', '/products');
  await find(page, RUN);
  await expect(page.getByRole('button', { name: `Print labels for ${SOAP}` })).toBeVisible();
  for (const name of ['Add product', 'Import', 'Export', /^Edit/]) await expect(page.getByRole('button', { name })).toHaveCount(0);
  await expect(page.getByRole('columnheader', { name: 'Purchase' })).toHaveCount(0);
  await page.goto(`/stock?q=${RUN}`);
  await expect(page.getByRole('button', { name: /^Adjust/ })).toHaveCount(0);
  const history = await page.getByRole('link', { name: `Stock history of ${SOAP}` }).getAttribute('href');
  for (const path of [`/products?q=${RUN}`, `/stock?q=${RUN}`, history!]) {
    const body = await (await page.request.get(path)).text(); // everything the server sends, not only what is shown
    expect(body).toContain(SOAP);
    expect(body).not.toMatch(/purchase\\?":|avg4|unit4|at cost/);
  }
  await page.goto(`/products?new=${UNKNOWN}`);
  await expect(drawer(page)).toHaveCount(0);
});

test('@phone products, drawer and stock fit a phone without sideways scrolling', async ({ page }) => {
  await open(page, 'admin', '/products');
  await find(page, RUN);
  const fits = () => page.evaluate(() => [document.querySelector('main')!, document.documentElement].every((e) => e.scrollWidth <= e.clientWidth));
  expect(await fits()).toBe(true);
  expect((await page.locator('label', { has: page.getByLabel(`Select ${PENS}`) }).boundingBox())!.width).toBeGreaterThanOrEqual(40);
  await page.getByRole('button', { name: `Edit ${PENS}` }).click();
  expect(await drawer(page).evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
  await drawer(page).getByRole('button', { name: 'Cancel' }).click();
  await page.goto(`/stock?q=${RUN}`);
  expect(await fits()).toBe(true);
});

for (const phone of ['', ' @phone']) test(`Sizes and colours: one form adds each with its own stock and barcode, ready for labels${phone}`, async ({ page }) => {
  await open(page, 'admin', '/products');
  await page.getByRole('button', { name: 'Add product' }).click();
  const d = drawer(page), name = n(phone ? 'Phone shirt' : 'Shirt');
  await d.getByLabel('Product name').fill(name);
  await d.getByLabel('Size type').selectOption('clothes');
  for (const s of ['L', 'M', 'Black']) await d.getByRole('button', { name: s, exact: true }).click();
  await d.getByLabel('Other colour').fill('navy blue'); await d.getByLabel('Other colour').press('Enter');
  await expect(d.getByRole('button', { name: 'Navy blue', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(d.getByText('This adds 4 products')).toBeVisible();
  await d.getByLabel('Selling price (₹)').fill('500'); await d.getByLabel('Purchase price (₹)').fill('300');
  await d.getByLabel('Stock of Black, M', { exact: true }).fill('2'); await d.getByLabel('Stock of Navy blue, L', { exact: true }).fill('3');
  expect(await d.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
  await d.getByRole('button', { name: 'Save and print labels' }).click();
  await expect(page.getByLabel(`Labels for ${name}, Black, M`)).toHaveValue('2');
  await expect(page.getByLabel(`Labels for ${name}, Navy blue, L`)).toHaveValue('3');
  await drawer(page).getByRole('button', { name: 'Close' }).last().click(); // the colour of one of them is changed: one at most
  await page.getByRole('button', { name: `Edit ${name}, Black, M` }).click();
  await expect(d.getByRole('button', { name: 'Black', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await d.getByRole('button', { name: 'Maroon', exact: true }).click(); await expect(d.getByRole('button', { name: 'Black', exact: true })).toHaveAttribute('aria-pressed', 'false');
  await d.getByRole('button', { name: 'Save product' }).click(); await expect(row(page, `${name}, Maroon, M`)).toBeVisible();
});
