// Home page figures (DSH-01…06). Same queries as the reports, so a number here equals the report it links to.
import type { Db } from '@/server/db';
import { AppError } from '@/server/errors';
import { can } from '@/server/auth/permissions';
import { addDays, ymd } from '@/lib/dates';
import { milliOf } from '@/lib/money';
import type { Actor } from './core';
import { moneyAccounts, partyBalances } from './ledger';
import { agrees, ledgerProfit, LOW, profitAndLoss, purchasesTotal, salesByPeriod, salesTotal, topProducts, type Range } from './reports';

/** Low stock, most urgent first (DSH-04). No cost fields: both roles get it. */
async function lowStock(db: Db, b: string) {
  const [rows, [n]] = await Promise.all([
    db.$queryRaw<{ id: string; name: string; unit: string; qty: { toFixed(n: number): string }; low: { toFixed(n: number): string } }[]>`
      SELECT p.id, p.name, p.unit, p."stockQty" AS qty, p."lowStockLevel" AS low FROM "Product" p WHERE p."businessId" = ${b}::uuid AND ${LOW} ORDER BY p."stockQty" / p."lowStockLevel", p.name LIMIT 10`,
    db.$queryRaw<{ n: bigint }[]>`SELECT COUNT(*) AS n FROM "Product" p WHERE p."businessId" = ${b}::uuid AND ${LOW}`,
  ]);
  return { count: Number(n!.n), rows: rows.map((r) => ({ id: r.id, name: r.name, unit: r.unit, qty: milliOf(r.qty), low: milliOf(r.low) })) };
}
const owed = (m: Map<string, number>) => { const all = [...m.values()]; return { due: all.reduce((a, n) => a + Math.max(0, n), 0), parties: all.filter((n) => n > 0).length, advance: all.reduce((a, n) => a + Math.max(0, -n), 0) }; };

export async function adminDashboard(db: Db, actor: Actor, range: Range, today = ymd()) {
  if (!can(actor, 'dashboard.full') || !can(actor, 'cost.view')) throw new AppError('NOT_ALLOWED', 'You do not have permission to see this.');
  const b = actor.businessId;
  const last30 = { from: addDays(today, -29), to: today };
  const [sales, purchases, profit, ledger, customers, suppliers, accounts, days, top] = await Promise.all([
    salesTotal(db, b, range), purchasesTotal(db, b, range), profitAndLoss(db, b, range), ledgerProfit(db, b, range), partyBalances(db, b, 'CUSTOMER'), partyBalances(db, b, 'SUPPLIER'), moneyAccounts(db, b),
    salesByPeriod(db, b, last30, 'day'), topProducts(db, b, last30, 6),
  ]);
  return {
    sales, purchases, profit, agrees: agrees(profit, ledger), customers: owed(customers), suppliers: owed(suppliers), accounts: accounts.filter((a) => a.active || a.balance), top,
    days: days.map((d) => ({ day: d.key, total: d.total })),
  };
}

/** Billing Staff: their own sales today and low stock. Nothing about the rest of the shop, cost or profit. */
export async function staffDashboard(db: Db, actor: Actor, today = ymd()) {
  const [sales, low] = await Promise.all([salesTotal(db, actor.businessId, { from: today, to: today }, actor.id), lowStock(db, actor.businessId)]);
  return { sales, low };
}
