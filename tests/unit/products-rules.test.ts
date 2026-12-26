import { describe, expect, it } from 'vitest';
import { parsePaise, parseQty, plainQty, qty, rupees } from '@/lib/money';
import {
  barcodeModules, checkDigit, checkProduct, customerPays, EMPTY, findByBarcode, isRetailBarcode, margin, netPrice,
  nextInStoreBarcode, stockStatus, stockValue, unitCost, type ProductView, type ShopSettings,
} from '@/app/(app)/products/_lib/rules';
import { toXlsx } from '@/lib/xlsx';
import { readXlsx } from '../xlsx';
import { baseName, colourText, fullName, sizeText } from '@/app/(app)/products/_lib/rules';
import { checkImport, parseCsv, productSheet, templateCsv } from '@/app/(app)/products/_lib/csv';
import { labelSheet, LAYOUTS, type LayoutId } from '@/app/(app)/products/_lib/labels';

const incl: ShopSettings = { name: 'Test shop', gstRegistered: true, pricesIncludeGst: true };
const excl = { ...incl, pricesIncludeGst: false };
const unregistered = { ...incl, gstRegistered: false };
const make = (over: Partial<ProductView> = {}): ProductView => ({ size: '', colour: '',
  id: 'p1', name: 'Soap', category: 'Personal care', unit: 'PCS', barcode: '8901234500064', sku: 'PC-1', hsn: '', gst: 1800, price: 11800, mrp: null, image: null,
  stock: 10_000, low: 5_000, active: true, hasHistory: true, cost: { purchase: 8000, avg4: 800_000 }, ...over,
});

describe('money and quantity text', () => {
  it('reads and writes exact values', () => {
    expect(parsePaise('1,234.5')).toBe(123450);
    expect(parsePaise('0.07')).toBe(7);
    expect(parseQty('2.125')).toBe(2125);
    for (const bad of ['', '-5', '1.234', 'abc', '1e3', '1.2.3', '9999999999', '99,50', '1,5', ',100']) expect(parsePaise(bad)).toBeNull();
    expect(rupees(18492050)).toBe('₹1,84,920.50');
    expect(rupees(-705)).toBe('−₹7.05');
    expect([0, 120_000, 2_500, -1_005].map(plainQty)).toEqual(['0', '120', '2.5', '-1.005']);
    expect(qty(1_234_500)).toBe('1,234.5');
  });
});

describe('price, GST and margin (pricing plan §2–3)', () => {
  it('matches the plan’s worked examples', () => {
    expect(margin(11800, 1800, 8000, incl)).toEqual({ net: 10000, profit: 2000, percent: '20.0%' });
    expect(margin(11800, 1800, 9440, unregistered)).toEqual({ net: 11800, profit: 2360, percent: '20.0%' });
    expect(margin(11800, 1800, 9440, incl).percent).toBe('5.6%');
    expect(netPrice(9999, 1800, incl)).toBe(8473); // 84.73 + 7.63 + 7.63 = 99.99
    expect(customerPays(9999, 1800, excl)).toBe(11799); // B6
    expect(customerPays(9999, 1800, incl)).toBe(9999);
  });
  it('shows a loss, and no percentage when there is no sale value', () => {
    expect(margin(10000, 0, 12000, incl)).toMatchObject({ profit: -2000, percent: '−20.0%' });
    expect(margin(10000, 0, 10001, incl)).toMatchObject({ profit: -1, percent: '0.0%' });
    expect(margin(4000, 0, 98, incl).percent).toBe('97.6%'); // 97.55 rounds up
    expect(margin(0, 0, 500, incl)).toMatchObject({ profit: -500, percent: '—' });
  });
  it('uses average cost, then purchase price, and flags a missing cost instead of using zero', () => {
    expect(unitCost({ purchase: 8000, avg4: 755_050 })).toBe(7551);
    expect(unitCost({ purchase: 8000, avg4: 0 })).toBe(8000);
    expect(unitCost({ purchase: 0, avg4: 0 })).toBeNull();
  });
});

describe('stock', () => {
  it('is low at the level itself and out at zero or below', () => {
    expect([10_000, 5_000, 0, -1_000].map((stock) => stockStatus({ stock, low: 5_000 }))).toEqual(['ok', 'low', 'out', 'out']);
  });
  it('is valued at average cost, and has no value without a cost', () => {
    expect(stockValue(make({ stock: 2_500, cost: { purchase: 0, avg4: 333_333 } }))).toBe(8333);
    expect(stockValue(make({ cost: { purchase: 0, avg4: 0 } }))).toBeNull();
    expect(stockValue(make({ cost: undefined }))).toBeNull();
    expect(stockValue(make({ stock: -1_500, cost: { purchase: 0, avg4: 1_000_000 } }))).toBe(-15000);
    expect(stockValue(make({ stock: 900_000_000_000, cost: { purchase: 0, avg4: 1_234_567 } }))).toBe(11_111_103_000_000);
  });
});

describe('barcodes', () => {
  it('checks the last digit', () => {
    expect(checkDigit('400638133393')).toBe('1');
    expect(['4006381333931', '96385074', '036000291452'].map(isRetailBarcode)).toEqual([true, true, true]);
    expect(['4006381333932', '123', 'ABC12345', '40063813339310'].map(isRetailBarcode)).toEqual([false, false, false, false]);
  });
  it('treats UPC-A and its EAN-13 form as the same code', () => {
    const p = make({ barcode: '036000291452' });
    expect(findByBarcode([p], '0036000291452')).toBe(p);
    expect(findByBarcode([make({ barcode: '' })], '')).toBeUndefined();
  });
  it('issues the next free in-store code starting with 2', () => {
    const first = nextInStoreBarcode(['8901234500064', '']);
    const second = nextInStoreBarcode([first]);
    expect(nextInStoreBarcode(['2999999999994'])).toMatch(/^2/);
    expect(first).toMatch(/^2\d{12}$/);
    expect(isRetailBarcode(first) && isRetailBarcode(second) && first !== second).toBe(true);
  });
  it('draws the standard bar pattern', () => {
    // Known EAN-13 encoding of 4006381333931
    expect(barcodeModules('4006381333931')).toBe('10100011010100111010111101111010001001011001101010100001010000101000010111010010000101100110101');
    expect(barcodeModules('96385074')).toHaveLength(67);
    expect(barcodeModules('4006381333932')).toBeNull();
  });
});

describe('checking a product', () => {
  const ok = { ...EMPTY, name: 'Tea', price: '100' };
  it('accepts the minimum, with MRP and cost left empty', () => {
    const { errors, values } = checkProduct(ok, []);
    expect(errors).toEqual({});
    expect(values).toMatchObject({ price: 10000, purchase: 0, mrp: null });
  });
  it('explains each mistake', () => {
    const { errors } = checkProduct({ ...ok, name: ' ', unit: 'BAG', barcode: '8901234500065', sku: 'pc-1', hsn: '12', gst: '12', purchase: '-1', price: '', mrp: '-2', stock: 'x', low: '1.2345' }, [make()]);
    expect(Object.keys(errors).sort()).toEqual(['barcode', 'gst', 'hsn', 'low', 'mrp', 'name', 'price', 'purchase', 'sku', 'stock', 'unit']);
    expect(errors.sku).toContain('Soap');
    expect(checkProduct({ ...ok, barcode: '8901234500064' }, [make()]).errors.barcode).toContain('Soap');
    expect(checkProduct({ ...ok, barcode: '8.90123E+12' }, []).errors.barcode).toContain('Excel');
  });
  it('allows a price of zero (the form asks first)', () => {
    expect(checkProduct({ ...ok, price: '0' }, []).errors).toEqual({});
  });
  it('stores the GST rate in hundredths', () => {
    expect(['0', '5', '18%', '40'].map((gst) => checkProduct({ ...ok, gst }, []).values.gst)).toEqual([0, 500, 1800, 4000]);
    expect(checkProduct({ ...ok, gst: '1800' }, []).errors.gst).toContain('0, 3, 5, 18, 40');
  });
  it('refuses opening stock worth more than the database can hold', () => {
    expect(checkProduct({ ...ok, stock: '999999999', purchase: '999999999' }, []).errors.stock).toContain('too large');
  });
});

describe('CSV import and export', () => {
  it('reads quotes, commas and line breaks inside cells', () => {
    expect(parseCsv('\uFEFFa,"b, ""c""\nd"\r\n1,2')).toEqual([['a', 'b, "c"\nd'], ['1', '2']]);
  });
  it('adds good rows and reports bad ones with their row number', () => {
    const csv = 'Name,Selling price,GST %,Barcode,Unit\r\nTea,"1,100.50",5%,,pcs\r\n\r\nBad,,5,,\r\nCopy,10,18,8901234500064,PCS\r\nNo tax,10,,,\r\n';
    const r = checkImport(csv, [make()]);
    expect(r.ready).toHaveLength(1);
    expect(r.ready[0]).toMatchObject({ name: 'Tea', price: 110050, gst: 500, unit: 'PCS' });
    expect(r.errors.map((e) => [e.row, e.messages.length])).toEqual([[4, 1], [5, 1], [6, 1]]);
    expect(r.errors[2]?.messages[0]).toContain('GST %');
  });
  it('finds duplicates inside the file', () => {
    const r = checkImport('Name,Selling price,GST %,SKU\nA,1,0,X\nB,1,0,x\n', []);
    expect([r.ready.length, r.errors.length]).toEqual([1, 1]);
  });
  it('does not add a product without SKU or barcode twice', () => {
    const csv = 'Name,Selling price,GST %\nTea,1,0\n';
    const { ready } = checkImport(csv, []);
    expect(checkImport(csv, ready).errors[0]?.messages[0]).toContain('already exists');
  });
  it('names the columns it does not use, and refuses a quote that is never closed', () => {
    expect(checkImport('Name,Selling price,GST %,Purchase price (₹)\nTea,1,0,5\n', []).ignored).toEqual(['Purchase price (₹)']);
    expect(checkImport('Name,Selling price,GST %,Note\nTea,1,0,"5 inch\nCup,1,0,\n', []).problem).toContain('never closed');
  });
  it('explains a wrong or empty file', () => {
    expect(checkImport('hello', []).problem).toContain('Selling price');
    expect(checkImport(templateCsv(), []).problem).toContain('no products');
  });
  it('exports a clean Excel list: text stays text, amounts are numbers', () => {
    const rows = readXlsx(toXlsx(productSheet([make({ name: '=cmd()', category: 'A <"B"> & C', active: false })], 'My shop'), (t) => (t === 'Yes' || t === 'No' ? `${t}!` : t)));
    expect([rows[0]![0], rows[1]![0]]).toEqual(['My shop', 'Products']);
    expect(rows.at(-2)!.slice(0, 3)).toEqual(['Name', 'Size', 'Colour']);
    expect([rows.at(-1)![0], rows.at(-1)![3], rows.at(-1)![10], rows.at(-1)!.at(-1)]).toEqual(['=cmd()', 'A <"B"> & C', '118.00', 'No!']);
  });
});

describe('labels', () => {
  const at = (id: LayoutId, count: number, p = make()) => labelSheet([{ product: p, count }], id, excl);
  it('fits every layout on its page, with room for the barcode', () => {
    for (const l of Object.values(LAYOUTS)) {
      expect(l.left + l.cols * l.w + (l.cols - 1) * l.gap).toBeLessThanOrEqual(l.page[0]);
      expect(l.top + l.rows * l.h).toBeLessThanOrEqual(l.page[1]);
      expect((95 + 18) * l.bar).toBeLessThanOrEqual(l.w - 2);
    }
  });
  it('starts a new page when one is full', () => {
    expect(at('A4_65', 66).match(/<section>/g)).toHaveLength(2);
    expect(at('ROLL_50x25', 3).match(/<section>/g)).toHaveLength(3);
  });
  it('shows what the customer pays, and MRP only when there is one', () => {
    const plain = at('A4_24', 1, make({ price: 9999 }));
    expect(plain).toContain('₹117.99');
    expect(plain).not.toContain('MRP');
    expect(at('A4_24', 1, make({ mrp: 12500 }))).toContain('MRP ₹125.00');
  });
  it('never lets a product name become HTML', () => {
    expect(at('A4_24', 1, make({ name: '<img src=x onerror=alert(1)>' }))).not.toContain('<img');
  });
});

it('one spelling for a size and a colour, and a name that carries them once', () => {
  expect([sizeText(' xl '), sizeText('free  size'), sizeText('2-3 y'), colourText('NAVY  blue')]).toEqual(['XL', 'Free size', '2-3 Y', 'Navy blue']);
  const v = { size: 'M', colour: 'Black' };
  expect([fullName('Shirt', v), fullName('Shirt, Black, M', v), fullName('Shirt', { size: '', colour: '' }), baseName({ name: 'Shirt, Black, M', ...v })]).toEqual(['Shirt, Black, M', 'Shirt, Black, M', 'Shirt', 'Shirt']);
});
