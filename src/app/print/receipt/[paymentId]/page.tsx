import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { PrintReceiptDocument } from '@/components/print/document';
import { asFormat } from '@/components/print/styles';
import { PrintToolbar } from '@/components/print/toolbar';
import { getDb } from '@/server/db';
import { requirePermission } from '@/server/auth/current-user';
import { can } from '@/server/auth/permissions';
import { printableReceipt } from '@/server/services/print';

export const metadata: Metadata = { title: 'Print receipt' };

export default async function Page({ params, searchParams }: { params: Promise<{ paymentId: string }>; searchParams: Promise<{ format?: string; auto?: string }> }) {
  const user = await requirePermission('payment.receive'), { paymentId: id } = await params, q = await searchParams;
  const doc = z.uuid().safeParse(id).success ? await printableReceipt(await getDb(), user.businessId, id, can(user, 'payment.pay')) : null;
  if (!doc) notFound();
  const format = asFormat(q.format, doc.shop.format);
  return <><PrintToolbar format={format} path={`/print/receipt/${id}`} auto={q.auto === '1'} /><PrintReceiptDocument doc={doc} format={format} /></>;
}
