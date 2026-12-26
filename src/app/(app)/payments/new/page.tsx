import { titled } from '@/i18n/server';
import { ymd } from '@/lib/dates';
import { requirePermission } from '@/server/auth/current-user';
import { getDb } from '@/server/db';
import { AppError } from '@/server/errors';
import { bankChoices, partyDues } from '@/server/services/payments';
import { readParams, type SearchParams } from '../_lib/params';
import { PaymentForm } from './payment-form';

export const generateMetadata = titled('New payment');

export default async function NewPaymentPage({ searchParams }: { searchParams: SearchParams }) {
  const q = await readParams(searchParams), kind = q.oneOf('kind', ['SUPPLIER']) ?? 'CUSTOMER', partyId = q.id('party');
  const user = await requirePermission(kind === 'CUSTOMER' ? 'payment.receive' : 'payment.pay'), db = await getDb();
  // an old link to someone who is not there opens the empty form
  const party = partyId ? await partyDues(db, user, kind, partyId).catch((e) => { if (e instanceof AppError) return null; throw e; }) : null;
  return <PaymentForm key={`${kind}${partyId}`} kind={kind} initial={party} banks={await bankChoices(db, user.businessId)} today={ymd()} />;
}
