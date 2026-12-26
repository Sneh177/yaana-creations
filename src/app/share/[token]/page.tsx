// Public bill page behind a secret link (PRT-05): only this bill, no cost, no internal ids.
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Download } from 'lucide-react';
import { PrintDocument } from '@/components/print/document';
import { buttonClass } from '@/components/ui';
import { getDb } from '@/server/db';
import { printableInvoice } from '@/server/services/print';
import { sharedInvoice } from '@/server/services/share';

export const metadata: Metadata = { title: 'Your bill', robots: { index: false, follow: false }, referrer: 'no-referrer' };

export default async function SharePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params, db = await getDb(), i = await sharedInvoice(db, token);
  const doc = i && await printableInvoice(db, i.businessId, i.id);
  if (!doc) notFound();
  return (
    <main className="min-h-dvh bg-surface-3 px-2 py-4 print:bg-white print:p-0">
      <div className="mb-4 text-center print:hidden"><a className={buttonClass('primary', 'lg')} href={`/share/${token}/pdf`} download><Download size={18} aria-hidden />Download PDF</a></div>
      <PrintDocument doc={doc} format="THERMAL_80" />
    </main>
  );
}
