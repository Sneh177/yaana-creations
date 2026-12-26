import Link from 'next/link';
import { cn, Table, Td, Th } from '@/components/ui';
import { fmtDate } from '@/lib/dates';
import { mulDiv, qty, rupees } from '@/lib/money';
import type { Cell, Column, ReportTable, Row } from '@/server/services/reports';
import { getTr } from '@/i18n/server';
import type { Tr } from '@/i18n/translate';

function show(kind: Column['kind'], v: Cell | undefined, tr: Tr): string {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return fmtDate(v);
  if (typeof v === 'string') return tr(v);
  return kind === 'money' ? rupees(v) : kind === 'cost' ? rupees(mulDiv(v, 1, 100)) : kind === 'qty' ? qty(v) : String(v);
}
const isNumber = (c: Column) => !['text', 'date', 'rate'].includes(c.kind);

export async function ReportTableView({ table, label }: { table: ReportTable; label: string }) {
  const tr = await getTr();
  const cls = (c: Column) => cn(c.wide && 'hidden md:table-cell print:table-cell', (c.kind === 'date' || c.key === 'number') && 'whitespace-nowrap');
  const linked = table.cols.find((c) => c.key === 'number' || c.key === 'name')?.key;
  const row = (r: Row, i: number) => (
    <tr key={i} className={cn(r.strong && 'font-semibold')}>
      {table.cols.map((c) => <Td key={c.key} num={isNumber(c)} className={cls(c)}>{r.href && c.key === linked ? <Link href={r.href} className="font-medium text-brand-600 hover:underline">{show(c.kind, r.cells[c.key], tr)}</Link> : show(c.kind, r.cells[c.key], tr)}</Td>)}
    </tr>
  );
  if (!table.rows.length) return <p className="px-4 py-10 text-center text-ink-2">{tr('Nothing to show here.')}</p>;
  return (
    <Table label={label} head={table.cols.map((c) => <Th key={c.key} num={isNumber(c)} className={cls(c)}>{tr(c.label)}</Th>)} foot={table.foot.length ? table.foot.map(row) : undefined}>
      {table.rows.map(row)}
    </Table>
  );
}
