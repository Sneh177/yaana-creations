import { DateInput } from '@/components/date-input';
import Form from 'next/form';
import { Wallet } from 'lucide-react';
import { cn, Badge, Button, ButtonLink, EmptyState, Field, Pager, Panel, Select, Stat, Table, Td, Th } from '@/components/ui';
import { fmtDate } from '@/lib/dates';
import { rupees } from '@/lib/money';
import { cancelPayment } from '@/server/actions/payments';
import { requirePermission } from '@/server/auth/current-user';
import { can } from '@/server/auth/permissions';
import { getDb } from '@/server/db';
import { listPayments, PAYMENT_PAGE } from '@/server/services/payments';
import { CancelButton } from './_components/cancel-button';
import { MODES } from './_components/how-modes';
import { PaymentHead } from './_components/payment-tabs';
import { readParams, type SearchParams } from './_lib/params';
import { getTr, titled } from '@/i18n/server';

export const generateMetadata = titled('Payments');

export default async function PaymentsPage({ searchParams }: { searchParams: SearchParams }) {
  const tr = await getTr();
  const user = await requirePermission('payment.receive'), admin = can(user, 'payment.pay'), q = await readParams(searchParams);
  const f = { partyId: q.id('party'), direction: q.oneOf('direction', ['IN', 'OUT']), mode: q.oneOf('mode', ['CASH', 'UPI', 'CARD', 'BANK']), from: q.day('from'), to: q.day('to'), page: q.page };
  const r = await listPayments(await getDb(), user, f);
  return (
    <div className="mx-auto max-w-[1280px]">
      <PaymentHead current="/payments" admin={admin} />
      <Form action="/payments" className="mb-4 grid grid-cols-2 items-end gap-3 md:grid-cols-[repeat(4,minmax(0,180px))_auto]">
        {f.partyId && <input type="hidden" name="party" value={f.partyId} />}
        <Field label={tr('From')} htmlFor="from"><DateInput id="from" name="from" defaultValue={f.from} /></Field>
        <Field label={tr('To')} htmlFor="to"><DateInput id="to" name="to" defaultValue={f.to} /></Field>
        <Field label={tr('Direction')} htmlFor="direction"><Select id="direction" name="direction" defaultValue={f.direction ?? ''}><option value="">{tr('In and out')}</option><option value="IN">{tr('Money in')}</option><option value="OUT">{tr('Money out')}</option></Select></Field>
        <Field label={tr('Mode')} htmlFor="mode-f"><Select id="mode-f" name="mode" defaultValue={f.mode ?? ''}><option value="">{tr('All modes')}</option>{Object.entries(MODES).map(([k, v]) => <option key={k} value={k}>{tr(v)}</option>)}</Select></Field>
        <div className="col-span-2 flex gap-2 md:col-span-1"><Button type="submit">{tr('Show')}</Button><ButtonLink variant="ghost" href="/payments">{tr('Clear')}</ButtonLink></div>
      </Form>
      <div className="mb-4 grid grid-cols-2 gap-3 md:max-w-lg"><Stat label={tr('Money in')} value={rupees(r.received)} /><Stat label={tr('Money out')} value={rupees(r.paid)} /></div>
      <Panel>
        {r.rows.length === 0 ? <EmptyState icon={Wallet} title={tr('No payments found')}>{tr('Money received or paid shows here, also from bills and returns.')}</EmptyState> : (
          <Table label={tr('Payments')} head={<><Th className="hidden md:table-cell">{tr('Date')}</Th><Th>{tr('Name')}</Th><Th className="hidden md:table-cell">{tr('For')}</Th><Th className="hidden md:table-cell">{tr('Mode')}</Th><Th num><span className="md:hidden">{tr('Amount')}</span><span className="hidden md:inline">{tr('In')}</span></Th><Th num className="hidden md:table-cell">{tr('Out')}</Th><Th className="relative"><span className="sr-only">{tr('Actions')}</span></Th></>}>
            {r.rows.map((p) => (
              <tr key={p.id} className={p.cancelled ? 'text-ink-2' : undefined}>
                <Td className="hidden whitespace-nowrap md:table-cell">{fmtDate(p.date)}</Td>
                <Td><span className="font-medium">{p.party === 'Walk-in customer' ? tr(p.party) : p.party}</span><span className="block text-xs font-normal text-ink-2 md:hidden">{fmtDate(p.date)}, {tr(MODES[p.mode])}{p.reference && ` ${p.reference}`}</span>{p.cancelled && <span className="block"><Badge tone="err">{tr('Cancelled')}</Badge> <span className="text-xs">{p.cancelReason}</span></span>}</Td>
                <Td className="hidden md:table-cell">{[...p.bills.slice(0, 3), ...(p.bills.length > 3 ? [`${p.bills.length - 3} more`] : []), ...(p.unapplied ? [`${rupees(p.unapplied)} on account`] : [])].join(', ')}</Td>
                <Td className="hidden md:table-cell">{tr(MODES[p.mode])}{p.reference && <span className="block text-xs text-ink-2">{p.reference}</span>}</Td>
                <Td num className={p.cancelled ? 'line-through' : undefined}>{p.direction === 'IN' ? rupees(p.amount) : <span className="md:hidden">{rupees(-p.amount)}</span>}</Td>
                <Td num className={cn('hidden md:table-cell', p.cancelled && 'line-through')}>{p.direction === 'OUT' ? rupees(p.amount) : ''}</Td>
                <Td><span className="flex flex-col items-end gap-1 md:flex-row md:justify-end">
                  {!p.cancelled && <a href={`/print/receipt/${p.id}`} target="_blank" className="grid h-10 place-items-center rounded-md px-2.5 text-sm font-medium text-brand-600 hover:bg-surface-2 md:h-7">{tr('Receipt')}</a>}
                  {admin && p.canCancel && <CancelButton id={p.id} action={cancelPayment} title={tr('Cancel payment')} label={tr(`Cancel payment of ${rupees(p.amount)}, ${p.party === 'Walk-in customer' ? tr(p.party) : p.party}`)} text={`${rupees(p.amount)}, ${p.party}, ${fmtDate(p.date)}. Bills it paid become unpaid again.`} />}
                </span></Td>
              </tr>
            ))}
          </Table>
        )}
        <Pager page={q.page} pageSize={PAYMENT_PAGE} total={r.count} path="/payments" params={{ party: f.partyId, direction: f.direction, mode: f.mode, from: f.from, to: f.to }} />
      </Panel>
    </div>
  );
}
