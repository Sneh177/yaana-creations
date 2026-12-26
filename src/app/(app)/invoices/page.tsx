import { DateInput } from '@/components/date-input';
import Link from 'next/link';
import { Plus, ReceiptText } from 'lucide-react';
import { Badge, Button, ButtonLink, cn, EmptyState, Field, Input, PageHeader, Pager, Panel, Select, Table, Td, Th } from '@/components/ui';
import { Thumb } from '@/components/thumb';
import { fmtDateTime, isYmd } from '@/lib/dates';
import { rupees } from '@/lib/money';
import { getDb } from '@/server/db';
import { requirePermission } from '@/server/auth/current-user';
import { can } from '@/server/auth/permissions';
import { listInvoices, PAGE_SIZE, type BillStatus, type InvoiceRow } from '@/server/services/billing';
import { STATUS, StatusBadge } from './_components/status';
import { getTr, titled } from '@/i18n/server';

export const generateMetadata = titled('Sales & invoices');
type Query = Partial<Record<'q' | 'from' | 'to' | 'status' | 'page', string | string[]>>;

/** The first products of a bill, one picture each, and how many more there are. */
function Pictures({ items }: { items: InvoiceRow['items'] }) {
  const each = [...new Map(items.map((i) => [i.id, i])).values()], more = each.length - 2;
  return <span className="flex items-center" title={each.map((i) => i.name).join(', ')}>
    {each.slice(0, 2).map((i, n) => <Thumb key={i.id} {...i} className={cn('size-10 bg-surface', n > 0 && '-ml-4 max-sm:hidden')} />)}
    {more > 0 && <span className="ml-1 text-xs text-ink-2 max-sm:hidden">+{more}</span>}<span className="sr-only">{each.map((i) => i.name).join(', ')}</span></span>;
}

export default async function InvoicesPage({ searchParams }: { searchParams: Promise<Query> }) {
  const tr = await getTr();
  const user = await requirePermission('invoice.view'), raw = await searchParams, one = (k: keyof Query) => { const v = raw[k]; return (Array.isArray(v) ? v[0] : v)?.trim() ?? ''; };
  const day = (s: string) => (isYmd(s) ? s : ''), q = one('q').slice(0, 100), from = day(one('from')), to = day(one('to'));
  const status = Object.hasOwn(STATUS, one('status')) ? (one('status') as BillStatus) : undefined, page = Math.min(100_000, Math.max(1, Math.trunc(Number(one('page'))) || 1));
  const { rows, total } = await listInvoices(await getDb(), user, { q, from, to, status, page });
  const cost = can(user, 'cost.view'), filtered = !!(q || from || to || status);
  return (
    <div className="mx-auto max-w-[1280px]">
      <PageHeader title={tr('Sales & invoices')} subtitle={user.role === 'ADMIN' ? tr('Every bill of the shop') : tr('Your own bills. Type a full bill number to find any bill')} actions={<ButtonLink variant="primary" href="/pos"><Plus size={16} aria-hidden />{tr('New bill')}</ButtonLink>} />
      <Panel>
        <form className="grid grid-cols-2 items-end gap-3 border-b border-line p-4 lg:grid-cols-[minmax(0,1fr)_auto_auto_auto_auto]" action="/invoices">
          <div className="col-span-2 lg:col-span-1"><Field label={tr('Find a bill')} htmlFor="q"><Input id="q" name="q" type="search" defaultValue={q} placeholder={tr('Bill number, customer or phone')} autoComplete="off" /></Field></div>
          <Field label={tr('From')} htmlFor="from"><DateInput id="from" name="from" defaultValue={from} /></Field>
          <Field label={tr('To')} htmlFor="to"><DateInput id="to" name="to" defaultValue={to} /></Field>
          <Field label={tr('Status')} htmlFor="status"><Select id="status" name="status" defaultValue={status ?? ''}><option value="">{tr('All')}</option>{Object.entries(STATUS).map(([k, [name]]) => <option key={k} value={k}>{tr(name)}</option>)}</Select></Field>
          <span className="flex gap-2"><Button type="submit" className="md:h-10">{tr('Show')}</Button>{filtered && <ButtonLink variant="ghost" href="/invoices" className="md:h-10">{tr('Clear')}</ButtonLink>}</span>
        </form>
        {rows.length === 0 ? <EmptyState icon={ReceiptText} title={filtered ? tr('No bills match') : tr('No bills yet')}>{filtered ? tr('Try another number, name or date.') : tr('Bills you finish on the Billing screen are listed here.')}</EmptyState> : (
          <Table label={tr('Bills')} head={<><Th>{tr('Items')}</Th><Th>{tr('Bill')}</Th><Th className="hidden md:table-cell">{tr('Date')}</Th><Th className="hidden sm:table-cell">{tr('Customer')}</Th><Th num>{tr('Total')}</Th><Th num className="hidden md:table-cell">{tr('Due')}</Th><Th>{tr('Status')}</Th>{cost && <Th num className="hidden lg:table-cell">{tr('Profit')}</Th>}</>}>
            {rows.map((r) => (
              <tr key={r.id} className="hover:bg-bg">
                <Td><Pictures items={r.items} /></Td>
                <Td><Link href={`/invoices/${r.id}`} className="tnum font-semibold whitespace-nowrap text-brand-600 hover:underline">{r.number}</Link><p className="text-xs text-ink-2 md:hidden">{fmtDateTime(r.date)}</p><p className="text-xs text-ink-2 sm:hidden">{r.customer || tr('Walk-in')}</p></Td>
                <Td className="hidden whitespace-nowrap md:table-cell">{fmtDateTime(r.date)}</Td>
                <Td className="hidden sm:table-cell">{r.customer || <span className="text-ink-2">{tr('Walk-in')}</span>}{r.phone && <p className="tnum text-xs text-ink-2">{r.phone}</p>}</Td>
                <Td num className="font-semibold">{rupees(r.total)}</Td>
                <Td num className="hidden md:table-cell">{r.due > 0 ? rupees(r.due) : '—'}</Td>
                <Td><StatusBadge status={r.status} />{r.returned > 0 && <p className="mt-1 text-xs whitespace-nowrap text-ink-2">{tr(`Returned ${rupees(r.returned)}`)}</p>}</Td>
                {cost && <Td num className="hidden lg:table-cell">{r.cost?.costMissing ? <Badge tone="warn">{tr('Cost missing')}</Badge> : r.status === 'CANCELLED' ? '—' : rupees(r.cost?.profit ?? 0)}</Td>}
              </tr>
            ))}
          </Table>
        )}
        <Pager page={page} pageSize={PAGE_SIZE} total={total} path="/invoices" params={{ q, from, to, status }} />
      </Panel>
    </div>
  );
}
