import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { z } from 'zod';
import { PrintDocument } from '@/components/print/document';
import { asFormat } from '@/components/print/styles';
import { PrintToolbar } from '@/components/print/toolbar';
import { getDb } from '@/server/db';
import { requirePermission } from '@/server/auth/current-user';
import { printableCreditNote } from '@/server/services/print';

export const metadata: Metadata = { title: 'Print credit note' };

export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ format?: string; auto?: string }> }) {
  const user = await requirePermission('invoice.view'), { id } = await params, q = await searchParams;
  const doc = z.uuid().safeParse(id).success ? await printableCreditNote(await getDb(), user.businessId, id) : null;
  if (!doc) notFound();
  const format = asFormat(q.format, doc.shop.format);
  return <><PrintToolbar format={format} path={`/print/credit-note/${id}`} auto={q.auto === '1'} /><PrintDocument doc={doc} format={format} /></>;
}
