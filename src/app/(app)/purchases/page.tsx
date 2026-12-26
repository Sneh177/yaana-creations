import { DateInput } from '@/components/date-input';
import Form from 'next/form';
import Link from 'next/link';
import { ShoppingBag } from 'lucide-react';
import { Button, ButtonLink, EmptyState, Field, Input, PageHeader, Pager, Panel, Select, Table, Td, Th } from '@/components/ui';
import { fmtDate } from '@/lib/dates';
import { rupees } from '@/lib/money';
import { requirePermission } from '@/server/auth/current-user';
import { getDb } from '@/server/db';
import { listPurchases, PURCHASE_PAGE } from '@/server/services/purchases';
import { readParams, type SearchParams } from '../payments/_lib/params';
import { StatusBadge } from './_components/status';
import { getTr, titled } from '@/i18n/server';

export const generateMetadata = titled('Purchases');

export default async function PurchasesPage({ searchParams }: { searchParams: SearchParams }) {
  const tr = await getTr();
  const user = await requirePermission('purchase.manage'), q = await readParams(searchParams);
  const f = { q: q.text('q'), supplierId: q.id('supplier'), status: q.oneOf('status', ['due', 'paid', 'cancelled']), from: q.day('from'), to: q.day('to'), page: q.page };
  const r = await listPurchases(await getDb(), user.businessId, f);
  return (
    <div className="mx-auto max-w-[1280px]">
      <PageHeader title={tr('Purchases')} actions={<ButtonLink variant="primary" href="/purchases/new">{tr('New purchase')}</ButtonLink>} />
      <Form action="/purchases" className="mb-4 grid grid-cols-2 items-end gap-3 md:grid-cols-[minmax(0,1fr)_repeat(3,minmax(0,160px))_auto]">
        {f.supplierId && <input type="hidden" name="supplier" value={f.supplierId} />}
        <div className="col-span-2 md:col-span-1"><Field label={tr('Search')} htmlFor="q"><Input id="q" name="q" type="search" defaultValue={f.q} placeholder={tr('Supplier or bill number')} /></Field></div>
        <Field label={tr('From')} htmlFor="from"><DateInput id="from" name="from" defaultValue={f.from} /></Field>
        <Field label={tr('To')} htmlFor="to"><DateInput id="to" name="to" defaultValue={f.to} /></Field>
        <Field label={tr('Status')} htmlFor="status"><Select id="status" name="status" defaultValue={f.status ?? ''}><option value="">{tr('All')}</option><option value="due">{tr('To pay')}</option><option value="paid">{tr('Nothing to pay')}</option><option value="cancelled">{tr('Cancelled')}</option></Select></Field>
        <div className="flex gap-2"><Button type="submit">{tr('Show')}</Button><ButtonLink variant="ghost" href="/purchases">{tr('Clear')}</ButtonLink></div>
      </Form>
      <Panel>
        {r.rows.length === 0 ? <EmptyState icon={ShoppingBag} title={tr('No purchases found')}>{tr('Enter a supplier\'s bill to add stock.')}</EmptyState> : (
          <Table label={tr('Purchases')} head={<><Th>{tr('Purchase')}</Th><Th className="hidden md:table-cell">{tr('Supplier')}</Th><Th className="hidden md:table-cell">{tr('Date')}</Th><Th num>{tr('Total')}</Th><Th num>{tr('To pay')}</Th><Th className="hidden md:table-cell">{tr('Status')}</Th></>}
            foot={<tr><Td>{tr(`${r.count} ${r.count === 1 ? 'purchase' : 'purchases'}, after returns`)}</Td><Td colSpan={2} className="hidden md:table-cell" /><Td num>{rupees(r.total)}</Td><Td num>{rupees(r.due)}</Td><Td className="hidden md:table-cell" /></tr>}>
            {r.rows.map((p) => (
              <tr key={p.id} className="hover:bg-surface-2">
                <Td><Link href={`/purchases/${p.id}`} className="font-medium whitespace-nowrap text-brand-600 hover:underline">{p.number}</Link>{p.billNo && <span className="block text-xs text-ink-2">{tr(`Bill ${p.billNo}`)}</span>}<span className="block text-xs font-normal text-ink-2 md:hidden">{p.supplier}, {fmtDate(p.date)}</span><span className="md:hidden"><StatusBadge status={p.status} /></span></Td>
                <Td className="hidden md:table-cell">{p.supplier}</Td><Td className="hidden whitespace-nowrap md:table-cell">{fmtDate(p.date)}</Td><Td num>{rupees(p.total)}</Td><Td num>{p.due ? rupees(p.due) : '–'}</Td><Td className="hidden md:table-cell"><StatusBadge status={p.status} /></Td>
              </tr>
            ))}
          </Table>
        )}
        <Pager page={q.page} pageSize={PURCHASE_PAGE} total={r.count} path="/purchases" params={{ q: f.q, supplier: f.supplierId, status: f.status, from: f.from, to: f.to }} />
      </Panel>
    </div>
  );
}
