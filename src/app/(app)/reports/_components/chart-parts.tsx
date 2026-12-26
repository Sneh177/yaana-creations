// Turns report figures into chart points; used by the dashboard and the reports page.
import { RankedBars, type Point } from '@/components/charts';
import { fmtDate, fmtMonth } from '@/lib/dates';
import { qty } from '@/lib/money';
import type { topProducts } from '@/server/services/reports';
import { getTr } from '@/i18n/server';

export const dayPoint = (day: string, value: number): Point => ({ key: day, label: fmtDate(day).slice(0, 6), full: fmtDate(day), value });
export const monthPoint = (month: string, value: number): Point => { const full = fmtMonth(`${month}-01`); return { key: month, label: full.slice(0, 3), full, value }; };
export async function TopProducts({ rows, empty }: { rows: Awaited<ReturnType<typeof topProducts>>; empty: string }) {
  const tr = await getTr();
  return <RankedBars label={tr('Best-selling products')} empty={empty} rows={rows.map((p) => ({ key: p.id, name: p.name, value: p.net, hint: tr(`${qty(p.qty)} ${p.unit} sold`), product: p }))} />;
}
