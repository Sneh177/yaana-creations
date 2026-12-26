// What a scanner sees: labels and UPI codes are drawn by the browser, photographed and read back. No sign-in and no database.
import { expect, test, type Page } from '@playwright/test';
import { upiLink, upiQrSvg } from '../../src/components/print/upi';
import { labelSheet, LAYOUTS, type LayoutId } from '../../src/app/(app)/products/_lib/labels';
import type { ProductView } from '../../src/app/(app)/products/_lib/rules';
import { picture, readEan13, readQr } from './decode';

test.use({ deviceScaleFactor: 4, viewport: { width: 1000, height: 1200 } });
const MM = 96 / 25.4, shop = { name: 'Yaana Creations', gstRegistered: true, pricesIncludeGst: true };
const product = (o: Partial<ProductView> = {}): ProductView => ({ id: 'p', name: 'Cotton Kurta', size: '', colour: '', category: '', unit: 'PCS', barcode: '2000000000015', sku: '', hsn: '', gst: 500, price: 49_900, mrp: null, image: null, stock: 0, low: 0, active: true, hasHistory: false, ...o });
const LONG = 'Embroidered Anarkali Kurta Set with Dupatta, royal blue and gold, size XXL', GUJ = 'સુતરાઉ કુર્તી, વાદળી રંગ, મોટી સાઇઝ';
const show = async (page: Page, html: string) => { await page.emulateMedia({ media: 'print' }); await page.setContent(html); };

for (const id of Object.keys(LAYOUTS) as LayoutId[]) {
  test(`${id}: the printed barcode reads back, with the right sizes`, async ({ page }) => {
    const l = LAYOUTS[id], list = [product(), product({ barcode: '8901234500064', name: LONG, price: 12_999_900, mrp: 14_999_900 }), product({ barcode: '4006381333931', name: GUJ, mrp: 99_900 })];
    await show(page, labelSheet(list.map((p) => ({ product: p, count: 1 })), id, shop));
    for (const [i, p] of list.entries()) {
      const label = page.locator('.label').nth(i), box = (await label.boundingBox())!;
      expect(box.width / MM).toBeCloseTo(l.w, 1); expect(box.height / MM).toBeCloseTo(l.h, 1);
      const got = readEan13(await picture(await label.locator('svg').screenshot()), 40)!; // a line across the bars
      expect(got?.code).toBe(p.barcode);
      expect(got.module / 4 / MM).toBeCloseTo(l.bar, 2);
      expect(got.quietLeft / got.module).toBeGreaterThan(10.5); expect(got.quietRight / got.module).toBeGreaterThan(6.5); // GS1: 11 and 7 modules
      // nothing is cut: the digits under the bars end inside the label, the prices fit, only a long name is shortened
      const cut = await label.evaluate((e) => ({ over: e.scrollHeight - e.clientHeight, price: [...e.querySelectorAll('.price,.code')].some((x) => x.scrollWidth > x.clientWidth) }));
      expect(cut.over).toBeLessThanOrEqual(0); expect(cut.price).toBe(false);
    }
  });
}

test('a full sheet and one more label make exactly two pages of the right paper', async ({ page }) => {
  for (const id of Object.keys(LAYOUTS) as LayoutId[]) {
    const l = LAYOUTS[id], n = l.cols * l.rows;
    await show(page, labelSheet([{ product: product(), count: n + 1 }], id, shop));
    const pdf = (await page.pdf({ preferCSSPageSize: true })).toString('latin1'), sizes = [...pdf.matchAll(/\/MediaBox\s*\[\s*0 0 ([\d.]+) ([\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])]);
    expect(sizes, id).toHaveLength(2);
    for (const [w, h] of sizes) { expect(Math.abs((w! * 25.4) / 72 - l.page[0])).toBeLessThan(0.6); expect(Math.abs((h! * 25.4) / 72 - l.page[1])).toBeLessThan(0.6); }
    const last = (await page.locator('.label').nth(n - 1).boundingBox())!;
    expect((last.x + last.width) / MM).toBeLessThanOrEqual(l.page[0] + 0.1);
  }
});

test('UPI codes hold the exact amount and readable names', async ({ page }) => {
  for (const u of [
    { upiId: 'shop@okbank', name: 'A & B Shop', amount: 35_405, note: 'INV/26-27/0001' },
    { upiId: 'yaana.creations@oksbi', name: 'યાના ક્રિએશન્સ', amount: 10_000, note: 'Shop bill' },
    { upiId: 'shop@upi', name: 'Shop = 100% "Best"?', amount: 1, note: '#1 + more' },
    { upiId: 'shop@upi', name: 'યાના ક્રિએશન્સ એન્ડ ફેશન હાઉસ, આણંદ વિદ્યાનગર રોડ', amount: 123_456_789, note: 'INV/26-27/0001' },
  ]) {
    await show(page, `<body style="margin:0;background:#fff"><div id="q" style="width:192px;height:192px">${upiQrSvg(u).replace('<svg', '<svg width="192" height="192"')}</div>`);
    const qr = readQr(await picture(await page.locator('#q').screenshot())), link = new URL(qr.text);
    expect(qr.text).toBe(upiLink(u)); expect(qr.quiet).toBeGreaterThanOrEqual(3.9);
    expect(34 / (qr.version * 4 + 25)).toBeGreaterThan(0.33); // mm per module on a receipt: about 3 dots of a thermal printer
    expect(link.searchParams.get('pa')).toBe(u.upiId); expect(link.searchParams.get('pn')).toBe([...u.name].slice(0, 40).join('').trim());
    expect(link.searchParams.get('am')).toBe(`${Math.floor(u.amount / 100)}.${String(u.amount % 100).padStart(2, '0')}`); expect(link.searchParams.get('cu')).toBe('INR');
  }
});
