// PERFORMANCE DATA ONLY: empties the *_perf database and fills it with about three years of a busy clothing shop.
//   node scripts/perf/fill.mjs     (applies the migrations first; PERF_BILLS=2000 for a quick small set)
// Everything is one transaction of bulk SQL, so the history triggers and every constraint apply as in the app. Each product keeps one cost
// for ever: the average cost then never moves and there are no cost differences. Speed does not depend on that, figures do not matter here.
import { execFileSync } from 'node:child_process';
import pg from 'pg';
import { perfUrl, root } from './perf-db.mjs';

const url = perfUrl(), SIZE = { products: 5000, customers: 5000, suppliers: 200, bills: Number(process.env.PERF_BILLS ?? 100_000), purchases: 3000, days: 1096 };
execFileSync(process.execPath, ['node_modules/prisma/build/index.js', 'migrate', 'deploy'], { cwd: root, env: { ...process.env, DATABASE_URL: url.href }, stdio: ['ignore', 'ignore', 'inherit'] });

const db = new pg.Client({ connectionString: url.href });
await db.connect();
const { rows: [{ name }] } = await db.query('SELECT current_database() AS name');
if (!name.endsWith('_perf')) throw new Error(`Refusing: connected to ${name}`);
const started = Date.now();
const run = async (what, sql) => { const t = Date.now(), r = await db.query(sql); console.log(`${String(Date.now() - t).padStart(7)} ms  ${what}${r.rowCount ? ` (${r.rowCount})` : ''}`); };

const FY = (d) => `(SELECT lpad((y % 100)::text, 2, '0') || lpad(((y + 1) % 100)::text, 2, '0') FROM (SELECT extract(year FROM ${d} + interval '330 minutes' - interval '3 months')::int AS y) f)`;
const DOC = (tag, fy, seq) => `'${tag}/' || left(${fy}, 2) || '-' || right(${fy}, 2) || '/' || lpad(${seq}::text, greatest(4, length(${seq}::text)), '0')`;
const pick = (list, i) => `(ARRAY[${list.map((x) => `'${x}'`).join(',')}])[1 + (${i})::int % ${list.length}]`;
const MODE = `(ARRAY['CASH','CASH','CASH','CASH','UPI','UPI','UPI','UPI','CARD','BANK'])[1 + floor(random() * 10)::int]`;
const ACCOUNTS = [['CASH', 'Cash', 'ASSET', true], ['BANK_1', 'Bank', 'ASSET', true], ['AR', 'Customers owe', 'ASSET'], ['AP', 'Owed to suppliers', 'LIABILITY'], ['INVENTORY', 'Stock', 'ASSET'],
  ['SALES', 'Sales', 'INCOME'], ['SALES_RETURN', 'Sales returns', 'INCOME'], ['COGS', 'Cost of goods sold', 'EXPENSE'], ['STOCK_ADJ', 'Stock loss and cost differences', 'EXPENSE'], ['EXPENSES', 'Expenses', 'EXPENSE'],
  ['ROUND_OFF', 'Round off', 'INCOME'], ['GST_OUT_CGST', 'CGST on sales', 'LIABILITY'], ['GST_OUT_SGST', 'SGST on sales', 'LIABILITY'], ['GST_OUT_IGST', 'IGST on sales', 'LIABILITY'],
  ['GST_IN_CGST', 'CGST on purchases', 'ASSET'], ['GST_IN_SGST', 'SGST on purchases', 'ASSET'], ['GST_IN_IGST', 'IGST on purchases', 'ASSET'], ['OPENING_EQUITY', 'Opening balances', 'EQUITY']];

try {
  await db.query('BEGIN');
  await db.query(`SET LOCAL timezone = 'UTC'; SET LOCAL work_mem = '64MB'; SET LOCAL jit = off; SET LOCAL max_parallel_workers_per_gather = 0; SELECT setseed(0.42)`);
  const { rows: tables } = await db.query(`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`);
  await run('emptied', `TRUNCATE ${tables.map((t) => `"${t.tablename}"`).join(', ')} RESTART IDENTITY CASCADE`);

  // ── Shop, people, products, parties ──
  await run('shop', `
    CREATE TEMP TABLE b ON COMMIT DROP AS SELECT gen_random_uuid() AS id, (date_trunc('day', now() + interval '330 minutes') - interval '330 minutes' - interval '${SIZE.days - 1} days')::timestamp(3) AS start;
    INSERT INTO "Business" (id, name, "gstRegistered", gstin, "stateCode", address, phone, email, "updatedAt") SELECT id, 'Speed Test Shop (generated data)', true, '24ABCDE1234F1Z5', '24', 'Test address, Station Road, Anand, Gujarat 388001', '9800000000', 'shop@example.com', now() FROM b;
    CREATE TEMP TABLE u ON COMMIT DROP AS SELECT i, gen_random_uuid() AS id FROM generate_series(0, 3) i;
    INSERT INTO "User" (id, "businessId", name, username, "passwordHash", role, "updatedAt") SELECT u.id, b.id, CASE i WHEN 0 THEN 'Perf Admin' ELSE 'Perf Staff ' || i END, CASE i WHEN 0 THEN 'perf-admin' ELSE 'perf-staff-' || i END, 'no-password', (CASE i WHEN 0 THEN 'ADMIN' ELSE 'STAFF' END)::"Role", now() FROM u, b;
    CREATE TEMP TABLE a ON COMMIT DROP AS SELECT gen_random_uuid() AS id, * FROM (VALUES ${ACCOUNTS.map(([c, n, t, m]) => `('${c}', '${n}', '${t}', ${!!m})`).join(', ')}) x(code, name, type, money);
    INSERT INTO "Account" (id, "businessId", code, name, type, "isMoney") SELECT a.id, b.id, code, name, type::"AccountType", money FROM a, b;
    INSERT INTO "Category" (id, "businessId", name) SELECT gen_random_uuid(), b.id, 'Category ' || lpad(i::text, 2, '0') FROM b, generate_series(1, 24) i;
    INSERT INTO "ExpenseCategory" (id, "businessId", name) SELECT gen_random_uuid(), b.id, n FROM b, unnest(ARRAY['Rent', 'Salary', 'Electricity', 'Transport', 'Other']) n`);
  await run('products prepared', `CREATE TEMP TABLE p ON COMMIT DROP AS SELECT *, CASE WHEN i % 200 = 0 THEN 0 ELSE round(sale * 0.55) END AS cost, CASE WHEN sale > 2500 THEN 18 ELSE 5 END AS rate, '20' || lpad(i::text, 10, '0') AS code12 FROM (
    SELECT i, gen_random_uuid() AS id, (300 + 100 * floor(random() * 27) - 1)::numeric AS sale,
      ${pick(['Cotton', 'Rayon', 'Silk', 'Linen', 'Denim', 'Georgette', 'Chiffon'], 'i / 7')} || ' ' || ${pick(['Kurti', 'Saree', 'Shirt', 'T-shirt', 'Jeans', 'Leggings', 'Dupatta', 'Frock', 'Shorts', 'Blouse', 'Palazzo', 'Night suit', 'Lehenga'], 'i')} || ' '
        || ${pick(['Blue', 'Red', 'Black', 'White', 'Green', 'Yellow', 'Pink', 'Maroon', 'Navy', 'Grey', 'Beige'], 'i / 3')} || ' ' || ${pick(['S', 'M', 'L', 'XL', 'XXL'], 'i')} || ' ' || lpad(i::text, 4, '0') AS name FROM generate_series(1, ${SIZE.products}) i) x`);
  await run('parties prepared', `CREATE TEMP TABLE c ON COMMIT DROP AS SELECT i, kind, gen_random_uuid() AS id, CASE WHEN kind = 'SUPPLIER' THEN 'Supplier ' ELSE '' END || ${pick(['Asha', 'Bhavesh', 'Chirag', 'Dipti', 'Esha', 'Falguni', 'Gaurav', 'Hetal', 'Ila', 'Jignesh', 'Kavita', 'Lata', 'Mahesh', 'Nidhi'], 'i')} || ' ' || ${pick(['Patel', 'Shah', 'Desai', 'Joshi', 'Mehta', 'Parmar', 'Solanki', 'Trivedi', 'Rana'], 'i / 5')} || ' ' || i AS name,
      (CASE WHEN kind = 'SUPPLIER' THEN 9700000000 ELSE 9810000000 END + i)::text AS phone, CASE WHEN i % 20 = 0 THEN '27' ELSE '24' END AS state, CASE WHEN i % 10 = 0 THEN 100 * (1 + i % 50) ELSE 0 END::numeric AS opening
    FROM (SELECT i, 'CUSTOMER' AS kind FROM generate_series(1, ${SIZE.customers}) i UNION ALL SELECT i, 'SUPPLIER' FROM generate_series(1, ${SIZE.suppliers}) i) x;
    CREATE UNIQUE INDEX ON c (kind, i); CREATE UNIQUE INDEX ON p (i); ANALYZE c; ANALYZE p`);
  await run('parties', `INSERT INTO "Party" (id, "businessId", kind, name, phone, "stateCode", address, "openingBalance", "createdAt", "updatedAt") SELECT c.id, b.id, kind::"PartyKind", name, phone, state, 'Near bus stand, Anand', opening, b.start, now() FROM c, b`);

  await run('products', `INSERT INTO "Product" (id, "businessId", "categoryId", name, sku, barcode, unit, hsn, "gstRate", "salePrice", mrp, "purchasePrice", "lowStockLevel", "stockQty", "avgCost", "lastPurchaseCost", "createdAt", "updatedAt")
    SELECT p.id, b.id, (SELECT id FROM "Category" WHERE name = 'Category ' || lpad((1 + p.i % 24)::text, 2, '0')), name, 'YC' || lpad(p.i::text, 5, '0'),
      code12 || ((10 - (SELECT sum(substr(code12, k, 1)::int * CASE WHEN k % 2 = 0 THEN 3 ELSE 1 END) FROM generate_series(1, 12) k) % 10) % 10), 'PCS', '6204', rate, sale, sale + 200, p.cost, 3, 0, p.cost, NULLIF(p.cost, 0), b.start, now() FROM p, b`);

  // ── Bills ──
  await run('bills prepared', `CREATE TEMP TABLE i0 ON COMMIT DROP AS SELECT x.*, ${FY('at')} AS fy FROM (
      SELECT gen_random_uuid() AS id, (b.start + (CASE WHEN random() < 0.12 THEN 280 + 365 * floor(random() * 3) + floor(random() * 50) ELSE floor(random() * ${SIZE.days}) END) * interval '1 day' + interval '10 hours' + random() * interval '11 hours')::timestamp(3) AS at,
        2 + floor(random() * 3)::int AS k, CASE WHEN random() < 0.6 THEN 1 + floor(${SIZE.customers} * random() ^ 2)::int END AS ci, floor(random() * 4)::int AS ui, random() AS fate, random() AS terms, random() AS split, random() AS later
      FROM b, generate_series(1, ${Math.round(SIZE.bills * 1.03)}) g) x WHERE at < now()::timestamp - interval '1 minute' ORDER BY random() LIMIT ${SIZE.bills};
    CREATE TEMP TABLE i1 ON COMMIT DROP AS SELECT i0.id, at, fy, row_number() OVER (PARTITION BY fy ORDER BY at, i0.id)::int AS seq, k, ui, c.id AS party, c.name AS cname, c.phone AS cphone, COALESCE(c.state, '24') AS state, split,
        CASE WHEN fate < 0.01 THEN 'CANCEL' WHEN fate < 0.04 AND at < now()::timestamp - interval '11 days' THEN 'RETURN' ELSE '' END AS fate,
        CASE WHEN fate < 0.04 OR c.id IS NULL OR terms < 0.8 THEN 'FULL' WHEN terms < 0.9 THEN 'PART' ELSE 'CREDIT' END AS terms, at < now()::timestamp - interval '60 days' AND later < 0.92 AS settled
      FROM i0 LEFT JOIN c ON c.kind = 'CUSTOMER' AND c.i = ci;
    CREATE UNIQUE INDEX ON i1 (id); ANALYZE i1`);
  await run('bill lines prepared', `CREATE TEMP TABLE l0 ON COMMIT DROP AS SELECT i1.id AS inv, i1.at, i1.state <> '24' AS inter, n, gen_random_uuid() AS id, 1 + floor(${SIZE.products} * random() ^ 2)::int AS pi, CASE WHEN random() < 0.85 THEN 1 ELSE 2 + floor(random() * 2) END::numeric AS qty, random() < 0.1 AS off FROM i1, LATERAL generate_series(1, i1.k) n;
    CREATE TEMP TABLE l ON COMMIT DROP AS SELECT z.*, taxable + 2 * half AS total FROM (SELECT y.*, round(taxable * rate / 200, 2) AS half FROM (SELECT x.*, gross - disc AS taxable FROM (
      SELECT l0.*, p.id AS product, p.name, p.sale, p.cost, p.rate, round(qty * sale * 100 / (100 + rate), 2) AS gross, CASE WHEN off THEN round(qty * sale * 10 / (100 + rate), 2) ELSE 0 END AS disc FROM l0 JOIN p ON p.i = pi) x) y) z;
    CREATE INDEX ON l (inv); ANALYZE l;
    CREATE TEMP TABLE i ON COMMIT DROP AS SELECT i1.*, s.*, round(raw) AS grand, round(raw) - raw AS round, ${DOC('INV', 'fy', 'seq')} AS number, COALESCE(r.credit, 0) AS credit, CASE terms WHEN 'FULL' THEN round(raw) WHEN 'PART' THEN round(raw * 0.4) ELSE 0 END AS paid
      FROM i1 JOIN (SELECT inv, sum(gross) AS gross, sum(disc) AS disc, sum(taxable) AS taxable, sum(half) AS half, sum(total) AS raw, sum(qty * cost) AS cost FROM l GROUP BY inv) s ON s.inv = i1.id
      LEFT JOIN (SELECT l.inv, l.total AS credit FROM l JOIN i1 ON i1.id = l.inv WHERE l.n = 1 AND i1.fate = 'RETURN') r ON r.inv = i1.id;
    CREATE UNIQUE INDEX ON i (id); ANALYZE i`);
  await run('returns prepared', `CREATE TEMP TABLE r ON COMMIT DROP AS SELECT x.*, row_number() OVER (PARTITION BY fy ORDER BY at, id)::int AS seq FROM (SELECT y.*, ${FY('at')} AS fy FROM (
      SELECT gen_random_uuid() AS id, gen_random_uuid() AS line, i.id AS inv, i.party, i.ui, i.state, i.cname, i.cphone, i.number AS bill, (i.at + (1 + floor(random() * 9)) * interval '1 day')::timestamp(3) AS at, l.id AS il, l.product, l.qty, l.taxable, l.half, l.total, l.cost, l.inter
      FROM i JOIN l ON l.inv = i.id AND l.n = 1 WHERE i.fate = 'RETURN') y) x`);
  const who = (party) => `jsonb_build_object('shop', jsonb_build_object('name', bz.name, 'address', bz.address, 'phone', bz.phone, 'gstin', bz.gstin, 'stateCode', bz."stateCode", 'email', bz.email), 'party', ${party})`;
  const customer = (t) => `CASE WHEN ${t}.party IS NULL THEN NULL ELSE jsonb_build_object('name', ${t}.cname, 'address', 'Near bus stand, Anand', 'phone', ${t}.cphone, 'gstin', NULL, 'stateCode', ${t}.state) END`;
  await run('bills', `INSERT INTO "Invoice" (id, "businessId", status, "fyCode", seq, number, "isGst", date, "partyId", "customerName", "customerPhone", "placeOfSupply", "interState", "pricesIncludeTax", "subTotal", "discountTotal", "taxableTotal", "cgstTotal", "sgstTotal", "igstTotal",
      "roundOff", "grandTotal", "costTotal", "amountPaid", "amountReturned", "printInfo", "clientRequestId", "shareToken", "createdById", "finalisedAt", "cancelledAt", "cancelledById", "cancelReason", "createdAt", "updatedAt")
    SELECT i.id, bz.id, (CASE fate WHEN 'CANCEL' THEN 'CANCELLED' ELSE 'FINAL' END)::"DocStatus", fy, seq, number, true, at, party, cname, cphone, state, state <> '24', true, gross, disc, taxable, CASE WHEN state = '24' THEN half ELSE 0 END, CASE WHEN state = '24' THEN half ELSE 0 END, CASE WHEN state = '24' THEN 0 ELSE 2 * half END,
      round, grand, cost, CASE WHEN fate = 'CANCEL' THEN 0 WHEN fate = 'RETURN' THEN grand - credit WHEN settled THEN grand ELSE paid END, credit, ${who(customer('i'))}, gen_random_uuid(), CASE WHEN split < 0.1 THEN replace(gen_random_uuid()::text, '-', '') END, u.id, at,
      CASE WHEN fate = 'CANCEL' THEN at + interval '30 minutes' END, CASE WHEN fate = 'CANCEL' THEN (SELECT id FROM u WHERE i = 0) END, CASE WHEN fate = 'CANCEL' THEN 'Wrong items' END, at, at FROM i JOIN u ON u.i = i.ui, "Business" bz ORDER BY at; ANALYZE "Invoice"`);
  await run('bill lines', `INSERT INTO "InvoiceLine" (id, "invoiceId", "lineNo", "productId", name, hsn, unit, qty, "unitPrice", "discountAmount", "taxableValue", "gstRate", cgst, sgst, igst, "lineTotal", "unitCost", "costTotal", "returnedQty")
    SELECT l.id, l.inv, n, product, name, '6204', 'PCS', qty, sale, l.disc, l.taxable, rate, CASE WHEN inter THEN 0 ELSE l.half END, CASE WHEN inter THEN 0 ELSE l.half END, CASE WHEN inter THEN 2 * l.half ELSE 0 END, l.total, l.cost, qty * l.cost, CASE WHEN i.fate = 'RETURN' AND n = 1 THEN qty ELSE 0 END
    FROM l JOIN i ON i.id = l.inv ORDER BY l.at, l.inv, n`);
  await run('sales returns', `INSERT INTO "SalesReturn" (id, "businessId", "invoiceId", "fyCode", seq, number, date, reason, "taxableTotal", "cgstTotal", "sgstTotal", "igstTotal", total, "costTotal", "refundedAmount", "printInfo", "clientRequestId", "createdById", "createdAt")
      SELECT r.id, bz.id, inv, fy, seq, ${DOC('CN', 'fy', 'seq')}, at, 'Size did not fit', taxable, CASE WHEN inter THEN 0 ELSE half END, CASE WHEN inter THEN 0 ELSE half END, CASE WHEN inter THEN 2 * half ELSE 0 END, total, qty * cost, total, ${who(customer('r'))}, gen_random_uuid(), u.id, at FROM r JOIN u ON u.i = r.ui, "Business" bz;
    INSERT INTO "SalesReturnLine" (id, "salesReturnId", "invoiceLineId", qty, "taxableValue", cgst, sgst, igst, "lineTotal", "unitCost", "costTotal") SELECT line, id, il, qty, taxable, CASE WHEN inter THEN 0 ELSE half END, CASE WHEN inter THEN 0 ELSE half END, CASE WHEN inter THEN 2 * half ELSE 0 END, total, cost, qty * cost FROM r`);

  // ── Purchases ──
  await run('purchases prepared', `CREATE TEMP TABLE q0 ON COMMIT DROP AS SELECT x.*, row_number() OVER (PARTITION BY fy ORDER BY at, id)::int AS seq FROM (SELECT y.*, ${FY('at')} AS fy FROM (
      SELECT gen_random_uuid() AS id, g, (b.start + floor(random() * ${SIZE.days - 20}) * interval '1 day' + interval '12 hours')::timestamp(3) AS at, 1 + floor(${SIZE.suppliers} * random() ^ 2)::int AS si, 4 + floor(random() * 9)::int AS k, random() < 0.5 AS now, random() < 0.06 AS back FROM b, generate_series(1, ${SIZE.purchases}) g) y) x;
    CREATE TEMP TABLE ql ON COMMIT DROP AS SELECT x.*, taxable + 2 * half AS total FROM (SELECT z.*, p.id AS product, p.cost, p.rate, qty * p.cost AS taxable, round(qty * p.cost * p.rate / 200, 2) AS half, CASE WHEN now AND back AND n = 1 THEN ceil(qty / 3) ELSE 0 END AS rqty
      FROM (SELECT q0.id AS q, now, back, n, gen_random_uuid() AS id, 1 + floor(${SIZE.products} * random() ^ 2)::int AS pi, 3 + floor(random() * 18)::numeric AS qty FROM q0, LATERAL generate_series(1, q0.k) n) z JOIN p ON p.i = CASE WHEN pi % 200 = 0 THEN pi - 1 ELSE pi END) x;
    CREATE TEMP TABLE qr ON COMMIT DROP AS SELECT x.*, row_number() OVER (PARTITION BY fy ORDER BY at, id)::int AS seq, taxable + 2 * half AS total FROM (SELECT gen_random_uuid() AS id, gen_random_uuid() AS line, q0.id AS q, q0.si, (q0.at + interval '3 days')::timestamp(3) AS at, ${FY("q0.at + interval '3 days'")} AS fy, ql.id AS il, ql.product, ql.cost, rqty AS qty, rqty * cost AS taxable, round(rqty * cost * rate / 200, 2) AS half FROM q0 JOIN ql ON ql.q = q0.id AND rqty > 0) x;
    CREATE TEMP TABLE q ON COMMIT DROP AS SELECT q0.*, c.id AS supplier, c.name AS sname, c.state <> '24' AS inter, s.taxable, s.half, round(raw) AS grand, round(raw) - raw AS round, ${DOC('PUR', 'q0.fy', 'q0.seq')} AS number, COALESCE(qr.total, 0) AS credit, NOT now AND q0.at < now()::timestamp - interval '45 days' AS settled
      FROM q0 JOIN c ON c.kind = 'SUPPLIER' AND c.i = si JOIN (SELECT q, sum(taxable) AS taxable, sum(half) AS half, sum(total) AS raw FROM ql GROUP BY q) s ON s.q = q0.id LEFT JOIN qr ON qr.q = q0.id`);
  const tax = (inter, half) => `CASE WHEN ${inter} THEN 0 ELSE ${half} END, CASE WHEN ${inter} THEN 0 ELSE ${half} END, CASE WHEN ${inter} THEN 2 * ${half} ELSE 0 END`, admin = '(SELECT id FROM u WHERE i = 0)';
  await run('purchases', `INSERT INTO "Purchase" (id, "businessId", "fyCode", seq, number, "supplierId", "supplierBillNo", "billDate", "interState", "taxableTotal", "cgstTotal", "sgstTotal", "igstTotal", "roundOff", "grandTotal", "inventoryValue", "amountPaid", "amountReturned", "clientRequestId", "createdById", "createdAt")
      SELECT q.id, b.id, fy, seq, number, supplier, 'SB-' || g, at, inter, taxable, ${tax('inter', 'half')}, round, grand, taxable, CASE WHEN now THEN grand - credit WHEN settled THEN grand ELSE 0 END, credit, gen_random_uuid(), ${admin}, at FROM q, b ORDER BY at;
    INSERT INTO "PurchaseLine" (id, "purchaseId", "lineNo", "productId", qty, "unitPrice", "taxableValue", "gstRate", cgst, sgst, igst, "lineTotal", "unitCost", "costTotal", "returnedQty") SELECT ql.id, ql.q, n, product, qty, cost, ql.taxable, rate, ${tax('q.inter', 'ql.half')}, total, cost, ql.taxable, rqty FROM ql JOIN q ON q.id = ql.q ORDER BY q.at, q.id, n;
    INSERT INTO "PurchaseReturn" (id, "businessId", "purchaseId", "fyCode", seq, number, date, reason, "taxableTotal", "cgstTotal", "sgstTotal", "igstTotal", total, "costTotal", "refundReceived", "clientRequestId", "createdById", "createdAt")
      SELECT qr.id, b.id, qr.q, qr.fy, qr.seq, ${DOC('DN', 'qr.fy', 'qr.seq')}, qr.at, 'Damaged pieces', qr.taxable, ${tax('q.inter', 'qr.half')}, qr.total, qr.taxable, qr.total, gen_random_uuid(), ${admin}, qr.at FROM qr JOIN q ON q.id = qr.q, b;
    INSERT INTO "PurchaseReturnLine" (id, "purchaseReturnId", "purchaseLineId", qty, "taxableValue", cgst, sgst, igst, "lineTotal", "unitCost", "costTotal") SELECT line, qr.id, il, qty, qr.taxable, ${tax('q.inter', 'qr.half')}, qr.total, cost, qr.taxable FROM qr JOIN q ON q.id = qr.q`);

  // ── Stock: movements in time order; opening stock covers whatever was sold before it was bought ──
  await run('stock corrections', `CREATE TEMP TABLE adj ON COMMIT DROP AS SELECT gen_random_uuid() AS id, p.id AS product, p.cost, -1::numeric AS qty, (b.start + (1 + floor(random() * ${SIZE.days - 3})) * interval '1 day' + interval '15 hours')::timestamp(3) AS at FROM b, generate_series(1, 1000) g JOIN p ON p.i = g * 5 - 1;
    INSERT INTO "StockAdjustment" (id, "businessId", "productId", date, "qtyChange", reason, "unitCost", "clientRequestId", "createdById", "createdAt") SELECT adj.id, b.id, product, at, qty, 'DAMAGED', cost, gen_random_uuid(), ${admin}, at FROM adj, b`);
  await run('movements prepared', `CREATE TEMP TABLE m ON COMMIT DROP AS SELECT x.*, sum(qty) OVER (PARTITION BY product ORDER BY made, key) AS running FROM (
      SELECT product, 'SALE' AS type, l.at, l.at AS made, -qty AS qty, l.cost, 'SALE:' || l.id AS key FROM l
      UNION ALL SELECT product, 'SALE_CANCEL', l.at, l.at + interval '30 minutes', qty, l.cost, 'SALE_CANCEL:' || l.id FROM l JOIN i ON i.id = l.inv WHERE i.fate = 'CANCEL'
      UNION ALL SELECT product, 'SALE_RETURN', at, at, qty, cost, 'SRET:' || line FROM r
      UNION ALL SELECT product, 'PURCHASE', q.at, q.at, qty, cost, 'PUR:' || ql.id FROM ql JOIN q ON q.id = ql.q
      UNION ALL SELECT product, 'PURCHASE_RETURN', at, at, -qty, cost, 'PRET:' || line FROM qr
      UNION ALL SELECT product, 'ADJUSTMENT', at, at, qty, cost, 'ADJ:' || id FROM adj) x;
    CREATE TEMP TABLE o ON COMMIT DROP AS SELECT p.id, p.cost, greatest(0, -COALESCE(low, 0)) + floor(random() * 12) AS opening, COALESCE(total, 0) AS moved FROM p LEFT JOIN (SELECT product, min(running) AS low, sum(qty) AS total FROM m GROUP BY product) s ON s.product = p.id;
    CREATE UNIQUE INDEX ON o (id); ANALYZE o`);
  await run('movements', `INSERT INTO "StockMovement" (id, "businessId", "productId", type, date, "qtyChange", "unitCost", "valueChange", "qtyAfter", "avgCostAfter", "sourceKey", "createdAt") SELECT gen_random_uuid(), b.id, o.id, 'OPENING', b.start, opening, cost, opening * cost, opening, cost, 'OPEN:' || o.id, b.start FROM o, b WHERE opening > 0;
    INSERT INTO "StockMovement" (id, "businessId", "productId", type, date, "qtyChange", "unitCost", "valueChange", "qtyAfter", "avgCostAfter", "sourceKey", "createdAt") SELECT gen_random_uuid(), b.id, product, type::"MovementType", at, qty, m.cost, qty * m.cost, opening + running, m.cost, key, made FROM m JOIN o ON o.id = m.product, b ORDER BY made, key;
    UPDATE "Product" SET "stockQty" = opening + moved FROM o WHERE o.id = "Product".id`);

  // ── Money ──
  await run('payments prepared', `CREATE TEMP TABLE pay ON COMMIT DROP AS SELECT gen_random_uuid() AS id, x.*, ${MODE} AS mode FROM (
      SELECT 'IN' AS dir, 'AR' AS side, party, at, CASE WHEN split < 0.05 AND terms = 'FULL' THEN floor(grand / 2) ELSE paid END AS amount, id AS inv, NULL::uuid AS pur, NULL::uuid AS sr, NULL::uuid AS pr, id AS ainv, NULL::uuid AS apur, ui FROM i WHERE paid > 0
      UNION ALL SELECT 'IN', 'AR', party, at, grand - floor(grand / 2), id, NULL, NULL, NULL, id, NULL, ui FROM i WHERE split < 0.05 AND terms = 'FULL'
      UNION ALL SELECT 'IN', 'AR', party, at + interval '30 days', grand - paid, NULL, NULL, NULL, NULL, id, NULL, ui FROM i WHERE terms <> 'FULL' AND settled
      UNION ALL SELECT 'OUT', 'AR', party, at + interval '30 minutes', grand, id, NULL, NULL, NULL, NULL, NULL, 0 FROM i WHERE fate = 'CANCEL'
      UNION ALL SELECT 'OUT', 'AR', party, at, total, NULL, NULL, id, NULL, NULL, NULL, ui FROM r
      UNION ALL SELECT 'OUT', 'AP', supplier, at + CASE WHEN now THEN interval '0' ELSE interval '35 days' END, grand, NULL, CASE WHEN now THEN id END, NULL, NULL, NULL, id, 0 FROM q WHERE now OR settled
      UNION ALL SELECT 'IN', 'AP', q.supplier, qr.at, qr.total, NULL, NULL, NULL, qr.id, NULL, NULL, 0 FROM qr JOIN q ON q.id = qr.q) x;
    UPDATE pay SET mode = 'BANK' WHERE side = 'AP'`);
  await run('payments', `INSERT INTO "Payment" (id, "businessId", direction, "partyId", date, amount, mode, "accountId", reference, "invoiceId", "purchaseId", "salesReturnId", "purchaseReturnId", "clientRequestId", "createdById", "createdAt")
      SELECT pay.id, b.id, dir::"PaymentDirection", party, at, amount, mode::"PaymentMode", a.id, CASE WHEN mode = 'UPI' THEN 'UPI' || floor(random() * 1e12) END, inv, pur, sr, pr, gen_random_uuid(), u.id, at FROM pay JOIN u ON u.i = pay.ui JOIN a ON a.code = CASE WHEN mode = 'CASH' THEN 'CASH' ELSE 'BANK_1' END, b ORDER BY at;
    INSERT INTO "PaymentAllocation" (id, "paymentId", "invoiceId", "purchaseId", amount) SELECT gen_random_uuid(), id, ainv, apur, amount FROM pay WHERE ainv IS NOT NULL OR apur IS NOT NULL ORDER BY at`);
  await run('expenses', `CREATE TEMP TABLE x ON COMMIT DROP AS SELECT gen_random_uuid() AS id, n, (b.start + (d + g % 28) * interval '1 day' + interval '13 hours')::timestamp(3) AS at, amount + floor(random() * 200) AS amount FROM b, generate_series(0, ${SIZE.days - 40}, 30) d, (VALUES ('Rent', 1, 45000), ('Salary', 4, 15000), ('Electricity', 1, 9000), ('Transport', 9, 400), ('Other', 15, 300)) k(n, many, amount), LATERAL generate_series(1, many) g;
    INSERT INTO "Expense" (id, "businessId", "categoryId", date, amount, mode, "accountId", "clientRequestId", "createdById", "createdAt") SELECT x.id, b.id, e.id, at, x.amount, 'BANK', a.id, gen_random_uuid(), ${admin}, at FROM x JOIN "ExpenseCategory" e ON e.name = x.n JOIN a ON a.code = 'BANK_1', b`);

  // ── Accounts: one balanced journal per document ──
  await run('journals', `CREATE TEMP TABLE j ON COMMIT DROP AS SELECT gen_random_uuid() AS id, x.* FROM (
      SELECT 'INVOICE' AS source, id AS src, false AS rev, at, at AS made, number AS memo FROM i
      UNION ALL SELECT 'INVOICE', id, true, at, at + interval '30 minutes', 'Cancelled' FROM i WHERE fate = 'CANCEL'
      UNION ALL SELECT 'SALES_RETURN', id, false, at, at, ${DOC('CN', 'fy', 'seq')} FROM r UNION ALL SELECT 'PURCHASE', id, false, at, at, number FROM q UNION ALL SELECT 'PURCHASE_RETURN', id, false, at, at, ${DOC('DN', 'fy', 'seq')} FROM qr
      UNION ALL SELECT 'PAYMENT', id, false, at, at, NULL FROM pay UNION ALL SELECT 'EXPENSE', id, false, at, at, n FROM x UNION ALL SELECT 'STOCK_ADJUSTMENT', id, false, at, at, NULL FROM adj WHERE cost > 0
      UNION ALL SELECT 'OPENING_BALANCE', c.id, false, start, start, 'Opening balance' FROM c, b WHERE opening > 0 UNION ALL SELECT 'OPENING_STOCK', b.id, false, start, start, 'Import of products' FROM b) x;
    CREATE UNIQUE INDEX ON j (src, rev); ANALYZE j;
    INSERT INTO "Journal" (id, "businessId", date, source, "sourceId", "isReversal", memo, "createdAt") SELECT j.id, b.id, at, source::"JournalSource", src, rev, memo, made FROM j, b ORDER BY made`);
  const gst = (side, sign) => `('GST_${side}_CGST', NULL::uuid, ${sign} CASE WHEN inter THEN 0 ELSE half END), ('GST_${side}_SGST', NULL, ${sign} CASE WHEN inter THEN 0 ELSE half END), ('GST_${side}_IGST', NULL, ${sign} CASE WHEN inter THEN 2 * half ELSE 0 END)`;
  await run('ledger entries', `CREATE TEMP TABLE e ON COMMIT DROP AS
      SELECT i.id AS src, rev, code, who, CASE WHEN rev THEN -amt ELSE amt END AS amt FROM (SELECT *, state <> '24' AS inter FROM i) i JOIN LATERAL (SELECT false AS rev UNION ALL SELECT true WHERE fate = 'CANCEL') v ON true, LATERAL (VALUES ${gst('OUT', '-')}, ('AR', party, grand), ('SALES', NULL, -taxable), ('ROUND_OFF', NULL, -round), ('COGS', NULL, cost), ('INVENTORY', NULL, -cost)) z(code, who, amt)
      UNION ALL SELECT id, false, code, who, amt FROM r, LATERAL (VALUES ${gst('OUT', '')}, ('AR', party, -total), ('SALES_RETURN', NULL, taxable), ('INVENTORY', NULL, qty * cost), ('COGS', NULL, -qty * cost)) z(code, who, amt)
      UNION ALL SELECT id, false, code, who, amt FROM q, LATERAL (VALUES ${gst('IN', '')}, ('AP', supplier, -grand), ('INVENTORY', NULL, taxable), ('ROUND_OFF', NULL, round)) z(code, who, amt)
      UNION ALL SELECT qr.id, false, code, who, amt FROM (SELECT qr.*, q.inter, q.supplier FROM qr JOIN q ON q.id = qr.q) qr, LATERAL (VALUES ${gst('IN', '-')}, ('AP', supplier, total), ('INVENTORY', NULL, -taxable)) z(code, who, amt)
      UNION ALL SELECT id, false, code, who, CASE WHEN dir = 'IN' THEN amt ELSE -amt END FROM pay, LATERAL (VALUES (CASE WHEN mode = 'CASH' THEN 'CASH' ELSE 'BANK_1' END, NULL::uuid, amount), (side, party, -amount)) z(code, who, amt)
      UNION ALL SELECT id, false, code, NULL, amt FROM x, LATERAL (VALUES ('EXPENSES', amount), ('BANK_1', -amount)) z(code, amt)
      UNION ALL SELECT id, false, code, NULL, amt FROM adj, LATERAL (VALUES ('INVENTORY', qty * cost), ('STOCK_ADJ', -qty * cost)) z(code, amt)
      UNION ALL SELECT id, false, code, who, amt FROM c, LATERAL (VALUES (CASE kind WHEN 'CUSTOMER' THEN 'AR' ELSE 'AP' END, id, CASE kind WHEN 'CUSTOMER' THEN opening ELSE -opening END), ('OPENING_EQUITY', NULL, CASE kind WHEN 'CUSTOMER' THEN -opening ELSE opening END)) z(code, who, amt)
      UNION ALL SELECT b.id, false, code, NULL, amt FROM b, (SELECT sum(opening * cost) AS v FROM o) s, LATERAL (VALUES ('INVENTORY', v), ('OPENING_EQUITY', -v)) z(code, amt);
    INSERT INTO "LedgerEntry" (id, "journalId", "accountId", "partyId", debit, credit) SELECT gen_random_uuid(), j.id, a.id, who, greatest(amt, 0), greatest(-amt, 0) FROM e JOIN j ON j.src = e.src AND j.rev = e.rev JOIN a ON a.code = e.code WHERE amt <> 0 ORDER BY j.made, j.id`);

  // ── What else the app writes ──
  await run('audit log', `INSERT INTO "AuditLog" ("businessId", "userId", action, "entityType", "entityId", after, at) SELECT b.id, u.id, action, type, src, after, z.at FROM (
      SELECT 0 AS ui, 'product.create' AS action, 'Product' AS type, p.id::text AS src, jsonb_build_object('name', name, 'unit', 'PCS', 'salePrice', sale::text, 'purchasePrice', cost::text) AS after, start AS at FROM p, b
      UNION ALL SELECT 0, 'party.create', 'Party', c.id::text, jsonb_build_object('kind', kind, 'name', name, 'phone', phone), start FROM c, b
      UNION ALL SELECT ui, 'invoice.finalise', 'Invoice', id::text, jsonb_build_object('number', number, 'total', grand::text, 'change', 0, 'stockWarnings', '[]'::jsonb), at FROM i
      UNION ALL SELECT 0, 'invoice.cancel', 'Invoice', id::text, jsonb_build_object('number', number, 'reason', 'Wrong items', 'refund', 'CASH'), at + interval '30 minutes' FROM i WHERE fate = 'CANCEL'
      UNION ALL SELECT ui, 'return.create', 'SalesReturn', id::text, jsonb_build_object('bill', bill, 'total', total::text), at FROM r UNION ALL SELECT 0, 'purchase.create', 'Purchase', id::text, jsonb_build_object('number', number, 'supplier', sname, 'total', grand::text), at FROM q
      UNION ALL SELECT ui, 'payment.receive', 'Payment', id::text, jsonb_build_object('amount', amount::text, 'mode', mode), at FROM pay WHERE side = 'AR' AND inv IS NULL AND sr IS NULL
      UNION ALL SELECT 0, 'expense.create', 'Expense', id::text, jsonb_build_object('category', n, 'amount', amount::text), at FROM x) z JOIN u ON u.i = z.ui, b ORDER BY z.at`);
  await run('number series', `INSERT INTO "NumberSeries" (id, "businessId", type, "fyCode", prefix, "nextSeq") SELECT gen_random_uuid(), b.id, type::"SeriesType", fy, tag || '/' || left(fy, 2) || '-' || right(fy, 2) || '/', max(seq) + 1 FROM b, (
      SELECT 'INVOICE' AS type, 'INV' AS tag, fy, seq FROM i UNION ALL SELECT 'CREDIT_NOTE', 'CN', fy, seq FROM r UNION ALL SELECT 'PURCHASE', 'PUR', fy, seq FROM q UNION ALL SELECT 'DEBIT_NOTE', 'DN', fy, seq FROM qr) z GROUP BY b.id, type, tag, fy`);
  await db.query('COMMIT');
  await run('vacuum and statistics', 'VACUUM ANALYZE');
  const { rows: size } = await db.query(`SELECT relname AS "table", n_live_tup::int AS rows, round(pg_table_size(relid) / 1048576.0, 1)::float AS "data MB", round(pg_indexes_size(relid) / 1048576.0, 1)::float AS "index MB" FROM pg_stat_user_tables ORDER BY pg_total_relation_size(relid) DESC LIMIT 16`);
  console.table(size);
  console.log(`Finished in ${Math.round((Date.now() - started) / 1000)} s. Check it with: node scripts/perf/bench.mjs check`);
  await db.end();
}
catch (e) { await db.query('ROLLBACK'); console.error(e.message, e.detail ?? '', e.where ?? ''); process.exit(1); }
