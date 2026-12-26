import type { ReactNode } from 'react';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { FileDown, Printer, Undo2 } from 'lucide-react';
import { Alert, buttonClass, ButtonLink, cn, PageHeader, Panel, Table, Td, Th } from '@/components/ui';
import { ShareInvoice } from '@/components/share-invoice';
import { fmtDateTime } from '@/lib/dates';
import { marginPercent, percent, qty, rupees } from '@/lib/money';
import { getDb } from '@/server/db';
import { requirePermission } from '@/server/auth/current-user';
import { can } from '@/server/auth/permissions';
import { getInvoice } from '@/server/services/billing';
import { CancelBill } from '../_components/cancel-bill';
import { MODE_TEXT, StatusBadge } from '../_components/status';
import { getTr, titled } from '@/i18n/server';
import { T } from '@/i18n/client';

export const generateMetadata = titled('Bill');
const Row = ({ label, children, strong }: { label: string; children: ReactNode; strong?: boolean }) => <div className={cn('flex justify-between gap-3', strong && 'border-t border-line pt-2 text-md font-semibold')}><dt className={strong ? '' : 'text-ink-2'}><T>{label}</T></dt><dd className="tnum">{children}</dd></div>;

export default async function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const tr = await getTr();
  const user = await requirePermission('invoice.view'), b = await getInvoice(await getDb(), user, (await params).id);
  if (!b) notFound();
  const live = b.status !== 'CANCELLED', left = b.lines.some((l) => l.returnedQty < l.qty);
  return (
    <div className="mx-auto max-w-[1100px]">
      <nav aria-label={tr('Breadcrumb')} className="mb-2 text-sm text-ink-2"><Link href="/invoices" className="text-brand-600 hover:underline">{tr('Sales & invoices')}</Link> › {b.number}</nav>
      <PageHeader title={b.number} subtitle={tr(`${b.isGst ? 'GST invoice' : 'Bill'} · ${fmtDateTime(b.date)} · by ${b.by}`)} actions={<>
        <a className={buttonClass()} href={`/print/invoice/${b.id}`} target="_blank" rel="noopener"><Printer size={16} aria-hidden />{tr('Print')}</a>
        <a className={buttonClass()} href={`/api/invoices/${b.id}/pdf`} target="_blank" rel="noopener"><FileDown size={16} aria-hidden />{tr('PDF')}</a>
        {live && <ShareInvoice invoiceId={b.id} phone={b.phone} />}
        {live && left && can(user, 'return.create') && <ButtonLink href={`/invoices/${b.id}/return`}><Undo2 size={16} aria-hidden />{tr('Return items')}</ButtonLink>}
        {live && !b.returns.length && can(user, 'invoice.cancel') && <CancelBill id={b.id} number={b.number} paid={b.paid} hasCustomer={!!b.partyId} />}
      </>} />
      {b.cancelled && <div className="mb-4"><Alert tone="warn">{tr(`Cancelled on ${fmtDateTime(b.cancelled.at)} by ${b.cancelled.by}. Reason: ${b.cancelled.reason}`)}</Alert></div>}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="grid min-w-0 content-start gap-4">
          <Panel title={tr('Items')}>
            <Table label={tr('Items')} head={<><Th>{tr('Item')}</Th><Th num>{tr('Qty')}</Th><Th num className="hidden sm:table-cell">{tr('Price')}</Th><Th num className="hidden md:table-cell">{tr('Discount')}</Th>{b.isGst && <Th num className="hidden md:table-cell">{tr('GST')}</Th>}<Th num>{tr('Amount')}</Th></>}>
              {b.lines.map((l) => (
                <tr key={l.id}>
                  <Td><p className="font-medium break-words">{l.name}</p>{l.returnedQty > 0 && <p className="text-xs text-warn">{tr(`${qty(l.returnedQty)} ${l.unit} returned`)}</p>}</Td>
                  <Td num>{qty(l.qty)} {tr(l.unit)}</Td><Td num className="hidden sm:table-cell">{rupees(l.price)}</Td><Td num className="hidden md:table-cell">{l.discount ? rupees(l.discount) : '—'}</Td>
                  {b.isGst && <Td num className="hidden md:table-cell">{rupees(l.cgst + l.sgst + l.igst)}<p className="text-xs text-ink-2">{percent(l.gstRate)}</p></Td>}<Td num className="font-semibold">{rupees(l.total)}</Td>
                </tr>
              ))}
            </Table>
          </Panel>
          {b.returns.length > 0 && (
            <Panel title={tr('Returns')}>
              <ul className="divide-y divide-line">{b.returns.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                  <div><p className="tnum font-medium">{r.number} · {rupees(r.total)}</p><p className="text-sm text-ink-2">{fmtDateTime(r.date)} · {r.by} · {r.reason}</p>
                    <p className="text-sm text-ink-2">{r.lines.map((x) => { const l = b.lines.find((y) => y.id === x.invoiceLineId)!; return `${qty(x.qty)} ${l.unit} ${l.name}`; }).join(', ')}{r.refunded > 0 && tr(` · ${rupees(r.refunded)} given back${r.refundMode ? ` by ${MODE_TEXT[r.refundMode]}` : ''}`)}</p></div>
                  <a className={buttonClass('secondary', 'sm')} href={`/print/credit-note/${r.id}`} target="_blank" rel="noopener"><Printer size={16} aria-hidden />{tr('Credit note')}</a>
                </li>
              ))}</ul>
            </Panel>
          )}
          <Panel title={tr('Payments')}>
            {b.payments.length === 0 ? <p className="px-4 py-4 text-ink-2">{tr('No money received for this bill yet.')}</p> : (
              <ul className="divide-y divide-line">{b.payments.map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-3 px-4 py-3"><div><p className="font-medium">{tr(`${p.direction === 'IN' ? 'Received' : 'Given back'} by ${MODE_TEXT[p.mode]}`)}{p.cancelled && tr(' (cancelled)')}</p><p className="text-sm text-ink-2">{fmtDateTime(p.date)}{p.reference && ` · ${p.reference}`}</p></div>
                  <p className={cn('tnum font-semibold', p.cancelled && 'text-ink-2 line-through')}>{rupees(p.direction === 'IN' ? p.amount : -p.amount)}</p></li>
              ))}</ul>
            )}
          </Panel>
        </div>
        <div className="grid content-start gap-4">
          <Panel title={tr('Customer')}><div className="px-4 py-3">{b.partyId ? <Link href={`/customers/${b.partyId}`} className="font-medium text-brand-600 hover:underline">{b.customer}</Link> : <p>{tr('Walk-in customer')}</p>}{b.phone && <p className="tnum text-ink-2">{b.phone}</p>}{b.gstin && <p className="tnum text-sm text-ink-2">{tr(`GSTIN ${b.gstin}`)}</p>}</div></Panel>
          <Panel title={tr('Summary')} action={<StatusBadge status={b.status} />}>
            <dl className="grid gap-1.5 px-4 py-3">
              <Row label={b.isGst ? tr('Value before GST') : tr('Items')}>{rupees(b.subTotal)}</Row>{b.discount > 0 && <Row label={tr('Discount')}>{rupees(-b.discount)}</Row>}
              {b.cgst + b.sgst > 0 && <><Row label={tr('CGST')}>{rupees(b.cgst)}</Row><Row label={tr('SGST')}>{rupees(b.sgst)}</Row></>}{b.igst > 0 && <Row label={tr('IGST')}>{rupees(b.igst)}</Row>}{b.roundOff !== 0 && <Row label={tr('Round off')}>{rupees(b.roundOff)}</Row>}
              <Row label={tr('Total')} strong>{rupees(b.total)}</Row>
              {live && <>{b.returned > 0 && <Row label={tr('Returned')}>{rupees(-b.returned)}</Row>}<Row label={tr('Paid')}>{rupees(b.paid)}</Row><Row label={tr('Still to pay')} strong>{rupees(b.due)}</Row></>}
            </dl>
          </Panel>
          {b.cost && live && (
            <Panel title={tr('Profit')}><div className="px-4 py-3">{b.cost.costMissing ? <Alert tone="warn">{tr('Cost missing: an item had no purchase price when it was sold, so the profit is not known.')}</Alert>
              : <><p className="tnum text-lg font-semibold">{rupees(b.cost.profit ?? 0)} <span className="text-sm font-normal text-ink-2">({marginPercent(b.cost.profit ?? 0, b.cost.netSales)})</span></p><p className="text-sm text-ink-2">{tr('Without GST, after returns. Only the admin sees this.')}</p></>}</div></Panel>
          )}
        </div>
      </div>
    </div>
  );
}
