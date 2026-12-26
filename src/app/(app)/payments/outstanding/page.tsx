import Link from 'next/link';
import { CircleCheck } from 'lucide-react';
import { ButtonLink, EmptyState, Pager, Panel, Table, Td, Th } from '@/components/ui';
import { rupees } from '@/lib/money';
import { requirePermission } from '@/server/auth/current-user';
import { can } from '@/server/auth/permissions';
import { getDb } from '@/server/db';
import { outstanding, PAYMENT_PAGE } from '@/server/services/payments';
import { PaymentHead } from '../_components/payment-tabs';
import { readParams, type SearchParams } from '../_lib/params';
import { getTr, titled } from '@/i18n/server';

export const generateMetadata = titled('Outstanding');
const COLS = [['d30', '0–30 days'], ['d60', '31–60 days'], ['d90', '61–90 days'], ['older', 'Over 90 days'], ['other', 'Opening and advances']] as const;

export default async function OutstandingPage({ searchParams }: { searchParams: SearchParams }) {
  const tr = await getTr();
  const q = await readParams(searchParams), kind = q.oneOf('kind', ['SUPPLIER']) ?? 'CUSTOMER', customers = kind === 'CUSTOMER';
  const user = await requirePermission(customers ? 'payment.receive' : 'payment.pay');
  const { rows, totals } = await outstanding(await getDb(), user, kind), path = '/payments/outstanding', amount = (n: number) => (n ? rupees(n) : '–');
  return (
    <div className="mx-auto max-w-[1280px]">
      <PaymentHead current={customers ? path : `${path}?kind=SUPPLIER`} admin={can(user, 'payment.pay')} />
      <Panel>
        {rows.length === 0 ? <EmptyState icon={CircleCheck} title={customers ? tr('No customer owes you money') : tr('You owe no supplier')} /> : (
          <Table label={customers ? tr('Customers owe us') : tr('We owe suppliers')} head={<><Th>{customers ? tr('Customer') : tr('Supplier')}</Th><Th num>{tr('Total')}</Th>{COLS.map(([k, l]) => <Th key={k} num>{tr(l)}</Th>)}<Th className="relative"><span className="sr-only">{tr('Actions')}</span></Th></>}
            foot={<tr><Td>{tr(`All ${rows.length}`)}</Td><Td num>{rupees(totals.total)}</Td>{COLS.map(([k]) => <Td key={k} num>{amount(totals[k])}</Td>)}<Td /></tr>}>
            {rows.slice((q.page - 1) * PAYMENT_PAGE, q.page * PAYMENT_PAGE).map((r) => (
              <tr key={r.id}>
                <Td><Link href={`/${customers ? 'customers' : 'suppliers'}/${r.id}`} className="font-medium text-brand-600 hover:underline">{r.name}</Link><span className="block text-xs text-ink-2">{r.phone}</span></Td>
                <Td num className="font-semibold">{rupees(r.total)}</Td>
                {COLS.map(([k]) => <Td key={k} num className={k === 'older' && r.older ? 'text-err' : undefined}>{amount(r[k])}</Td>)}
                <Td>{r.total > 0 && <ButtonLink size="sm" href={`/payments/new?kind=${kind}&party=${r.id}`}>{customers ? tr('Receive') : tr('Pay')}</ButtonLink>}</Td>
              </tr>
            ))}
          </Table>
        )}
        <Pager page={q.page} pageSize={PAYMENT_PAGE} total={rows.length} path={path} params={{ kind: customers ? undefined : kind }} />
      </Panel>
      <p className="mt-3 text-sm text-ink-2">{tr('Days are counted from the bill date. A minus amount is an advance or credit not yet used for a bill.')}</p>
    </div>
  );
}
