import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ChevronDown, Download, Printer } from 'lucide-react';
import { Alert, Button, buttonClass, ButtonLink, Input, PageHeader, Pager, Panel } from '@/components/ui';
import { fmtDate, fmtDateTime, fmtMonth, ymd } from '@/lib/dates';
import { requirePermission } from '@/server/auth/current-user';
import { getDb } from '@/server/db';
import { isReport, PAGE_SIZE, readAsk, REPORTS, runReport } from '@/server/services/reports';
import { PrintNow } from '../_components/print-now';
import { RangeBar, segment } from '../_components/range-bar';
import { ReportTableView } from '../_components/report-table';
import { SimpleProfit } from '../_components/simple-profit';
import { getTr } from '@/i18n/server';

type Props = { params: Promise<{ report: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { report } = await params;
  return { title: isReport(report) ? REPORTS[report].title : 'Not found' };
}

// Paper: only the report, without the app's frame, which scrolls inside the window
const PRINT_CSS = `@media print { @page { size: A4 landscape; margin: 10mm } html, body { height: auto; background: #fff } aside, div:has(> #main) > header { display: none !important }
  div:has(> div > #main), div:has(> #main) { display: block !important; height: auto !important } #main { overflow: visible !important; padding: 0 !important }
  #main .overflow-x-auto { overflow: visible } #main td, #main th { height: auto; padding: 3px 6px; font-size: 11px } #main thead { display: table-header-group } #main tfoot { display: table-row-group } #main tr { break-inside: avoid } }`;

export default async function ReportPage({ params, searchParams }: Props) {
  const tr = await getTr();
  const { report: id } = await params, sp = await searchParams;
  if (!isReport(id)) notFound();
  const d: { title: string; period: string; choices?: Record<string, string> } = REPORTS[id], user = await requirePermission(REPORTS[id].action);
  const ask = readAsk(id, sp), printing = sp.print === '1';
  const report = await runReport(await getDb(), user, id, printing ? { ...ask, page: null } : ask);
  const path = `/reports/${id}`, { from, to } = ask.range, month = from.slice(0, 7);
  const keep: Record<string, string> = d.period === 'range' ? { range: 'custom', from, to } : d.period === 'month' ? { month, by: ask.by } : {};
  const query = (more: Record<string, string> = {}) => new URLSearchParams({ ...keep, ...more }).toString();
  const period = d.period === 'now' ? tr(`As of ${fmtDateTime(new Date())}`) : d.period === 'month' ? fmtMonth(from) : from === to ? fmtDate(from) : tr(`${fmtDate(from)} to ${fmtDate(to)}`);

  const simple = printing ? undefined : report.profit; // on paper: the full table
  const tables = <>
        {report.tables.map((t, i) => (
          <Panel key={t.title ?? i} title={t.title && tr(t.title)}>
            <ReportTableView table={t} label={tr(t.title ?? d.title)} />
            {!printing && t.count > t.rows.length && <Pager page={ask.page} pageSize={PAGE_SIZE} total={t.count} path={path} params={keep} />}
          </Panel>
        ))}
        {report.notes.length > 0 && <div className="grid gap-1 text-sm text-ink-2">{report.notes.map((n) => <p key={n}>{tr(n)}</p>)}</div>}
  </>;

  return (
    <div className="mx-auto max-w-[1280px]">
      <style>{PRINT_CSS}</style>
      {!printing && <p className="mb-2 text-sm print:hidden"><Link href="/reports" className="text-brand-600 hover:underline">{tr('All reports')}</Link></p>}
      <PageHeader title={tr(d.title)} subtitle={printing ? `${user.business.name} · ${period}` : period} actions={<span className="flex flex-wrap gap-2 print:hidden">
        {printing ? <PrintNow /> : <>
          <a href={`/api/exports/${id}?${query()}`} download className={buttonClass()}><Download size={16} aria-hidden /> {tr('Download Excel')}</a>
          <ButtonLink href={`${path}?${query({ print: '1' })}`} target="_blank" prefetch={false}><Printer size={16} aria-hidden /> {tr('Print / PDF')}</ButtonLink>
        </>}
      </span>} />

      {!printing && d.period === 'range' && <RangeBar path={path} range={ask.range} presets={['today', 'yesterday', 'month', 'last-month', 'fy']} />}
      {!printing && d.period === 'month' && (
        <div className="mb-4 flex flex-wrap items-center gap-2 print:hidden">
          <form action={path} className="flex items-center gap-2" key={month}>
            <input type="hidden" name="by" value={ask.by} />
            <Input type="month" name="month" aria-label={tr('Month')} defaultValue={month} max={ymd().slice(0, 7)} required className="md:h-9" /><Button type="submit">{tr('Show')}</Button>
          </form>
          <nav aria-label={tr('Ranking')} className="flex flex-wrap gap-2">
            {Object.entries(d.choices ?? {}).map(([by, label]) => <Link key={by} href={`${path}?${query({ by })}`} aria-current={ask.by === by ? 'true' : undefined} className={segment(ask.by === by)}>{tr(label)}</Link>)}
          </nav>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4">
        {report.warnings.map((w) => <Alert key={w} tone="warn">{w}</Alert>)}
        {report.missingCost && <p className="text-sm print:hidden"><Link href="/products?show=nocost" className="font-medium text-brand-600 hover:underline">{tr('Show products without a cost')}</Link> {tr('and add their purchase price, so that the next sales have one.')}</p>}
        {simple ? <>
          <SimpleProfit p={simple} withGst={sp.gst === '1'} href={(on) => `${path}?${query(on ? { gst: '1' } : {})}`} />
          <details className="group">
            <summary className="flex h-11 w-fit cursor-pointer list-none items-center gap-2 rounded-md border border-line-strong bg-surface px-3.5 font-medium hover:bg-surface-2 [&::-webkit-details-marker]:hidden"><ChevronDown size={18} aria-hidden className="transition-transform group-open:rotate-180" />{tr('See all details')}</summary>
            <div className="mt-4 grid gap-4">{tables}</div>
          </details>
        </> : tables}
      </div>
    </div>
  );
}
