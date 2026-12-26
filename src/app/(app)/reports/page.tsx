// Reports in pictures: four graphs for a period. The full tables stay one click away, under "All detailed reports".
import Link from 'next/link';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { Alert, PageHeader, Panel } from '@/components/ui';
import { ColumnChart, RankedBars } from '@/components/charts';
import { fmtDate } from '@/lib/dates';
import { requirePermission } from '@/server/auth/current-user';
import { can } from '@/server/auth/permissions';
import { getDb } from '@/server/db';
import { incomplete, missingWarnings, readRange, reportCharts, reportsFor, stockLossLabel, type Range } from '@/server/services/reports';
import { dayPoint, monthPoint, TopProducts } from './_components/chart-parts';
import { RangeBar } from './_components/range-bar';
import { getTr, titled } from '@/i18n/server';

export const generateMetadata = titled('Reports & profit');
type Search = Record<string, string | string[] | undefined>;
type Listed = ReturnType<typeof reportsFor>;

export default async function ReportsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const tr = await getTr();
  const user = await requirePermission('report.ownSales'), reports = reportsFor(user), charts = can(user, 'report.all') && can(user, 'cost.view');
  if (!charts) return <div className="mx-auto max-w-[1280px]"><PageHeader title={tr('Reports')} /><ReportList reports={reports} /></div>;
  const range = readRange(await searchParams, 'month');
  return (
    <div className="mx-auto max-w-[1280px]">
      <PageHeader title={tr('Reports')} subtitle={range.from === range.to ? fmtDate(range.from) : tr(`${fmtDate(range.from)} to ${fmtDate(range.to)}`)} />
      <RangeBar path="/reports" range={range} presets={['today', '7days', 'month', 'last-month', 'fy']} />
      <Charts range={range} d={await reportCharts(await getDb(), user, range)} />
      <details className="group mt-6">
        <summary className="flex h-11 w-fit cursor-pointer list-none items-center gap-2 rounded-md border border-line-strong bg-surface px-3.5 font-medium hover:bg-surface-2 [&::-webkit-details-marker]:hidden"><ChevronDown size={18} aria-hidden className="transition-transform group-open:rotate-180" />{tr('All detailed reports')}</summary>
        <div className="mt-4"><ReportList reports={reports} /></div>
      </details>
    </div>
  );
}

async function Charts({ d, range }: { d: Awaited<ReturnType<typeof reportCharts>>; range: Range }) {
  const tr = await getTr();
  const p = d.profit, part = incomplete(p), empty = 'No sales in this period.', q = `?range=custom&from=${range.from}&to=${range.to}`;
  const link = (href: string) => <Link href={href} className="text-sm font-medium text-brand-600 hover:underline">{tr('Details')}</Link>;
  const money = [['Sales without GST', p.netSales], ['Cost of the goods sold', p.cogs], ...(p.stockLoss ? [[stockLossLabel(p.stockLoss), p.stockLoss]] : []), ['Expenses', p.expenseTotal], ...(p.roundOff ? [['Round off', p.roundOff]] : []), [part ? 'Net profit, incomplete' : 'Net profit', p.netProfit]] as [string, number][];
  return (
    <>
      {part && <div className="mb-4 grid gap-2">{missingWarnings(p.missing).map((w) => <Alert key={w} tone="warn">{tr(w)} <Link href="/products?show=nocost" className="font-medium underline">{tr('Show products without a cost')}</Link></Alert>)}</div>}
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
        <Panel title={tr('Sales')} action={link(`/reports/sales${q}`)}><ColumnChart label={tr('Sales')} empty={empty} points={d.series.map((x) => (d.by === 'day' ? dayPoint : monthPoint)(x.key, x.total))} /></Panel>
        <Panel title={tr('Profit')} action={link(`/reports/profit-loss${q}`)}><RankedBars label={tr('Profit')} empty={empty} rows={money.map(([name, value]) => ({ key: name, name: tr(name), value }))} /></Panel>
        <Panel title={tr('Best-selling products')} action={link(`/reports/sales-products${q}`)}><TopProducts rows={d.top} empty={empty} /></Panel>
        <Panel title={tr('How customers paid')} action={link(`/reports/sales-modes${q}`)}><RankedBars label={tr('How customers paid')} empty={empty} rows={d.modes.map((m) => ({ key: m.name, name: tr(m.name), value: m.value }))} /></Panel>
      </div>
    </>
  );
}

async function ReportList({ reports }: { reports: Listed }) {
  const tr = await getTr();
  return (
    <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
      {[...new Set(reports.map((r) => r.group))].map((group) => (
        <Panel key={group} title={tr(group)}>
          <ul className="divide-y divide-line">
            {reports.filter((r) => r.group === group).map((r) => (
              <li key={r.id}>
                <Link href={`/reports/${r.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-surface-2">
                  <span className="flex-1"><span className="block font-medium">{tr(r.title)}</span><span className="block text-sm text-ink-2">{tr(r.what)}</span></span>
                  <ChevronRight size={18} aria-hidden className="text-ink-2" />
                </Link>
              </li>
            ))}
          </ul>
        </Panel>
      ))}
    </div>
  );
}
