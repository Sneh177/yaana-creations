import Link from 'next/link';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { Alert, ButtonLink, PageHeader, Panel, Stat, Table, Td, Th } from '@/components/ui';
import { fmtDate, fmtDateTime } from '@/lib/dates';
import { mulDiv, percent, qty, rupees } from '@/lib/money';
import { requirePermission } from '@/server/auth/current-user';
import { getDb } from '@/server/db';
import { bankChoices } from '@/server/services/payments';
import { getPurchase } from '@/server/services/purchases';
import { MODES } from '../../payments/_components/how-modes';
import { StatusBadge } from '../_components/status';
import { PurchaseActions } from './purchase-actions';
import { getTr, titled } from '@/i18n/server';

export const generateMetadata = titled('Purchase');

export default async function PurchasePage({ params }: { params: Promise<{ id: string }> }) {
  const tr = await getTr();
  const user = await requirePermission('purchase.manage'), db = await getDb(), { id } = await params;
  const p = z.uuid().safeParse(id).success ? await getPurchase(db, user.businessId, id) : null;
  if (!p) notFound();
  const pieces = new Map<string, number>(); // labels only for what is still here
  for (const l of p.lines) pieces.set(l.productId, (pieces.get(l.productId) ?? 0) + l.qty - l.returnedQty);
  const labels = [...pieces].filter(([, n]) => n > 0).map(([k, n]) => `${k}:${Math.ceil(n / 1000)}`).join(',');
  const totals: [string, number][] = [['Without GST', p.taxable], ...(p.igst ? [['IGST', p.igst]] : [['CGST', p.cgst], ['SGST', p.sgst]]) as [string, number][]];
  if (p.roundOff) totals.push(['Round off', p.roundOff]);
  return (
    <div className="mx-auto max-w-[1280px]">
      <PageHeader title={p.number} subtitle={<Link href="/purchases" className="hover:underline">{tr('Purchases')}</Link>} actions={p.status === 'FINAL' && <>
        {labels && <ButtonLink href={`/products?labels=${labels}`}>{tr('Print labels for this purchase')}</ButtonLink>}
        {p.due > 0 && <ButtonLink href={`/payments/new?kind=SUPPLIER&party=${p.supplier.id}`}>{tr('Pay supplier')}</ButtonLink>}
        <PurchaseActions purchase={p} banks={await bankChoices(db, user.businessId)} />
      </>} />
      <div className="grid grid-cols-1 gap-4">
        {p.cancelled && <Alert tone="err">{tr(`Cancelled on ${fmtDateTime(p.cancelled.at)} by ${p.cancelled.by}: ${p.cancelled.reason}`)}</Alert>}
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label={tr('Bill total')} value={rupees(p.total)} /><Stat label={tr('Paid for this bill')} value={rupees(p.paid)} /><Stat label={tr('Returned')} value={rupees(p.returned)} /><Stat label={tr('Still to pay')} value={rupees(p.due)} />
        </div>
        <Panel className="flex flex-wrap items-start justify-between gap-4 p-4">
          <div><p className="text-sm text-ink-2">{tr('Supplier')}</p><p className="text-md font-semibold">{p.supplier.name}</p><p className="text-sm text-ink-2">{[p.supplier.phone, p.supplier.gstin && `GSTIN ${p.supplier.gstin}`].filter(Boolean).join(' · ')}</p></div>
          <div><p className="text-sm text-ink-2">{tr('Supplier\'s bill')}</p><p>{p.billNo || tr('No number')}, {fmtDate(p.date)}</p><p className="text-sm text-ink-2">{tr(`Entered ${fmtDateTime(p.createdAt)} by ${p.createdBy}`)}</p></div>
          <StatusBadge status={p.state} />
        </Panel>
        <Panel title={tr('Items')}>
          <Table label={tr('Items')} head={<><Th>{tr('Product')}</Th><Th num>{tr('Quantity')}</Th><Th num>{tr('Price')}</Th><Th num className="hidden md:table-cell">{tr('Discount')}</Th><Th num className="hidden md:table-cell">{tr('GST')}</Th><Th num>{tr('Total')}</Th><Th num className="hidden md:table-cell">{tr('Cost of one')}</Th></>}>
            {p.lines.map((l) => (
              <tr key={l.id}>
                <Td className="font-medium">{l.name}{l.returnedQty > 0 && <span className="block text-xs font-normal text-ink-2">{tr(`${qty(l.returnedQty)} returned`)}</span>}<span className="block text-xs font-normal text-ink-2 md:hidden">{l.discount > 0 && tr(`Discount ${rupees(l.discount)}, `)}{tr(`GST ${percent(l.gstRate)}, cost of one ${rupees(mulDiv(l.unitCost4, 1, 100))}`)}</span></Td><Td num>{qty(l.qty)} {tr(l.unit)}</Td><Td num>{rupees(l.price)}</Td>
                <Td num className="hidden md:table-cell">{l.discount ? rupees(l.discount) : '–'}</Td><Td num className="hidden md:table-cell">{rupees(l.cgst + l.sgst + l.igst)} <span className="text-xs text-ink-2">({percent(l.gstRate)})</span></Td><Td num>{rupees(l.total)}</Td><Td num className="hidden md:table-cell">{rupees(mulDiv(l.unitCost4, 1, 100))}</Td>
              </tr>
            ))}
          </Table>
          <dl className="ml-auto grid max-w-xs gap-1.5 border-t border-line p-4">
            {totals.map(([k, n]) => <div key={k} className="flex justify-between text-ink-2"><dt>{tr(k)}</dt><dd className="tnum">{rupees(n)}</dd></div>)}
            <div className="flex justify-between text-md font-semibold"><dt>{tr('Bill total')}</dt><dd className="tnum">{rupees(p.total)}</dd></div>
            <div className="flex justify-between text-ink-2"><dt>{tr('Added to stock at cost')}</dt><dd className="tnum">{rupees(p.cost)}</dd></div>
          </dl>
        </Panel>
        {p.returns.length > 0 && (
          <Panel title={tr('Returned to supplier')}>
            <Table label={tr('Returns')} head={<><Th>{tr('Debit note')}</Th><Th className="hidden md:table-cell">{tr('Date')}</Th><Th className="hidden md:table-cell">{tr('Reason')}</Th><Th num>{tr('Amount')}</Th><Th num>{tr('Money back')}</Th><Th className="relative"><span className="sr-only">{tr('Print')}</span></Th></>}>
              {p.returns.map((r) => <tr key={r.id}><Td className="font-medium whitespace-nowrap">{r.number}<span className="block whitespace-normal text-xs font-normal text-ink-2 md:hidden">{fmtDate(r.date)}, {r.reason}</span></Td><Td className="hidden whitespace-nowrap md:table-cell">{fmtDate(r.date)}</Td><Td className="hidden md:table-cell">{r.reason}</Td><Td num>{rupees(r.total)}</Td><Td num>{r.refund ? rupees(r.refund) : '–'}</Td><Td><a href={`/print/debit-note/${r.id}`} target="_blank" className="font-medium text-brand-600 hover:underline">{tr('Print debit note')}</a></Td></tr>)}
            </Table>
          </Panel>
        )}
        {p.payments.length > 0 && (
          <Panel title={tr('Payments')}>
            <Table label={tr('Payments')} head={<><Th>{tr('Date')}</Th><Th>{tr('Mode')}</Th><Th num>{tr('Paid')}</Th><Th num>{tr('Came back')}</Th><Th className="relative"><span className="sr-only">{tr('Receipt')}</span></Th></>}>
              {p.payments.map((x) => <tr key={x.id} className={x.cancelled ? 'text-ink-2 line-through' : undefined}><Td className="whitespace-nowrap">{fmtDate(x.date)}</Td><Td>{tr(MODES[x.mode])}{x.reference && ` · ${x.reference}`}</Td><Td num>{x.direction === 'OUT' ? rupees(x.amount) : ''}</Td><Td num>{x.direction === 'IN' ? rupees(x.amount) : ''}</Td><Td>{!x.cancelled && <a href={`/print/receipt/${x.id}`} target="_blank" className="font-medium text-brand-600 hover:underline">{tr('Receipt')}</a>}</Td></tr>)}
            </Table>
          </Panel>
        )}
      </div>
    </div>
  );
}
