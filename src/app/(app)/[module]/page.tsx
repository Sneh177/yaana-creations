import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Construction } from 'lucide-react';
import { EmptyState, PageHeader, Panel } from '@/components/ui';
import { MODULES } from '@/components/shell/nav';
import { requirePermission } from '@/server/auth/current-user';

// Every MVP module already has its route and permission check; its screen is built in the phase shown.
export async function generateMetadata({ params }: { params: Promise<{ module: string }> }): Promise<Metadata> {
  const m = MODULES[(await params).module];
  return { title: m?.title ?? 'Not found' };
}

export default async function ModulePage({ params }: { params: Promise<{ module: string }> }) {
  const m = MODULES[(await params).module];
  if (!m) notFound();
  await requirePermission(m.action); // server-side: Billing Staff cannot open Admin modules even by typing the URL
  return (
    <div className={m.title === 'Billing' ? 'p-4 md:p-6' : 'mx-auto max-w-[1280px]'}>
      <PageHeader title={m.title} />
      <Panel>
        <EmptyState icon={Construction} title={`${m.title} is built in Phase ${m.phase}`}>{m.what}</EmptyState>
      </Panel>
    </div>
  );
}
