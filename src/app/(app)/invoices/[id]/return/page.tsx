import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { PageHeader } from '@/components/ui';
import { fmtDateTime } from '@/lib/dates';
import { getDb } from '@/server/db';
import { requirePermission } from '@/server/auth/current-user';
import { getInvoice } from '@/server/services/billing';
import { ReturnForm } from './return-form';
import { getTr, titled } from '@/i18n/server';

export const generateMetadata = titled('Return items');

export default async function ReturnPage({ params }: { params: Promise<{ id: string }> }) {
  const tr = await getTr();
  const user = await requirePermission('return.create'), b = await getInvoice(await getDb(), user, (await params).id);
  if (!b) notFound();
  if (b.status === 'CANCELLED') redirect(`/invoices/${b.id}`);
  return (
    <div className="mx-auto max-w-[900px]">
      <nav aria-label={tr('Breadcrumb')} className="mb-2 text-sm text-ink-2"><Link href="/invoices" className="text-brand-600 hover:underline">{tr('Sales & invoices')}</Link> › <Link href={`/invoices/${b.id}`} className="text-brand-600 hover:underline">{b.number}</Link> {tr('› Return')}</nav>
      <PageHeader title={tr(`Return items from ${b.number}`)} subtitle={`${b.customer || tr('Walk-in customer')} · ${fmtDateTime(b.date)}`} />
      <ReturnForm bill={{ id: b.id, total: b.total, returned: b.returned, paid: b.paid, hasCustomer: !!b.partyId, lines: b.lines.map((l) => ({ id: l.id, name: l.name, unit: l.unit, qty: l.qty, returnedQty: l.returnedQty, taxable: l.taxable, cgst: l.cgst, sgst: l.sgst, igst: l.igst })) }} />
    </div>
  );
}
