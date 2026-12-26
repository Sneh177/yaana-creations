// Reports in pictures: what was earned, then graphs for a period. The full tables stay one click away, under "All detailed reports".
import Link from 'next/link';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { Alert, cn, PageHeader, Panel } from '@/components/ui';
import { ColumnChart, RankedBars } from '@/components/charts';
import { fmtDate } from '@/lib/dates';
import { qty, rupees } from '@/lib/money';
import { requirePermission } from '@/server/auth/current-user';
import { can } from '@/server/auth/permissions';
import { getDb } from '@/server/db';
import { incomplete, missingWarnings, readRange, reportCharts, reportsFor, type Range } from '@/server/services/reports';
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
  const sold = (rows: typeof d.sizes, dots = false) => rows.map((x) => ({ key: x.name, name: tr(x.name), value: x.qty, text: tr(`${qty(x.qty)} sold`), hint: rupees(x.net), colour: dots ? x.name : undefined }));
  const lost = p.netProfit < 0, other = p.stockLoss !== 0 || p.roundOff !== 0;
  const box = (label: string, amount: number, hint: string, tone = 'border-line bg-surface [&_dd>span:last-child]:text-ink-2') => (
    <div className={cn('rounded-lg border p-4', tone)}><dt className="font-medium">{tr(label)}</dt><dd><span className="tnum block text-xl font-semibold">{rupees(amount)}</span><span className="block text-sm">{tr(hint)}</span></dd></div>
  );
  const none = (text: string) => <p className="px-4 py-8 text-center text-ink-2">{tr(text)} <Link href="/products" className="font-medium text-brand-600 hover:underline">{tr('Open products')}</Link></p>;
  return (
    <>
      {part && <div className="mb-4 grid gap-2">{missingWarnings(p.missing).map((w) => <Alert key={w} tone="warn">{tr(w)} <Link href="/products?show=nocost" className="font-medium underline">{tr('Show products without a cost')}</Link></Alert>)}</div>}
      <section aria-label={tr('How much you earned')} className="mb-4">
        <dl className="grid grid-cols-1 gap-3 min-[480px]:grid-cols-2 lg:grid-cols-4">
          {box('You sold', p.netSales, 'Without GST')}
          {box('These items cost you', p.cogs, part ? 'Some items have no purchase price, so this is too low' : 'What you paid to buy them')}
          {box('Your expenses', p.expenseTotal, 'Rent, electricity, salary and others')}
          {box(lost ? 'You lost' : 'You earned', Math.abs(p.netProfit), part ? 'Not final: some sales have no cost' : other ? 'After stock loss and bill rounding too' : 'What is left for you', lost ? 'border-transparent bg-err-bg text-err' : 'border-transparent bg-ok-bg text-ok')}
        </dl>
        <p className="mt-2 text-right">{link(`/reports/profit-loss${q}`)}</p>
      </section>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Panel className="lg:col-span-2" title={tr('Sales')} action={link(`/reports/sales${q}`)}><ColumnChart label={tr('Sales')} empty={empty} points={d.series.map((x) => (d.by === 'day' ? dayPoint : monthPoint)(x.key, x.total))} /></Panel>
        <Panel title={tr('How customers paid')} action={link(`/reports/sales-modes${q}`)}><RankedBars label={tr('How customers paid')} empty={empty} rows={d.modes.map((m) => ({ key: m.name, name: tr(m.name), value: m.value }))} /></Panel>
        <Panel title={tr('Best-selling products')} action={link(`/reports/sales-products${q}`)}><TopProducts rows={d.top} empty={empty} /></Panel>
        <Panel title={tr('Best-selling sizes')} action={link(`/reports/sales-sizes${q}`)}>{d.sizes.length ? <RankedBars label={tr('Best-selling sizes')} empty={empty} rows={sold(d.sizes)} /> : none('No product with a size was sold in this period. Add sizes to your products to see this graph.')}</Panel>
        <Panel title={tr('Best-selling colours')} action={link(`/reports/sales-colours${q}`)}>{d.colours.length ? <RankedBars label={tr('Best-selling colours')} empty={empty} rows={sold(d.colours, true)} /> : none('No product with a colour was sold in this period. Add colours to your products to see this graph.')}</Panel>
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
