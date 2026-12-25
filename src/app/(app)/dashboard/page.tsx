import type { Metadata } from 'next';
import { ChartColumn, Database, Package, ReceiptText } from 'lucide-react';
import { Badge, ButtonLink, EmptyState, Kbd, PageHeader, Panel } from '@/components/ui';
import { requireUser } from '@/server/auth/current-user';
import { can } from '@/server/auth/permissions';
import { getDb } from '@/server/db';
import { dbInfo } from '@/server/services/system';

export const metadata: Metadata = { title: 'Dashboard' };

export default async function DashboardPage() {
  const user = await requireUser();
  const admin = can(user, 'dashboard.full');
  const info = admin ? await dbInfo(await getDb()) : null;
  const today = new Intl.DateTimeFormat('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' }).format(new Date());

  return (
    <div className="mx-auto max-w-[1280px]">
      <PageHeader subtitle={today} title={`Welcome, ${user.name.split(' ')[0]}`}
        actions={<ButtonLink href="/pos" variant="primary">New bill <Kbd>F1</Kbd></ButtonLink>} />

      <div className="grid gap-4 lg:grid-cols-3">
        <Panel title="Today’s business" className="lg:col-span-2">
          {/* No made-up figures: the numbers appear once billing and purchases exist (Phases 7–8). */}
          <EmptyState icon={ChartColumn} title="Sales and profit will show here">
            {admin
              ? 'Once bills, purchases and expenses are recorded, this shows today’s sales, gross and net profit, money to collect and pay, and cash and bank balances.'
              : 'Once billing starts, this shows your sales for today and products running low.'}
          </EmptyState>
        </Panel>
        <Panel title="Low stock">
          <EmptyState icon={Package} title="No products yet">Products running low on stock will be listed here.</EmptyState>
        </Panel>
        <Panel title="Recent bills" className="lg:col-span-2">
          <EmptyState icon={ReceiptText} title="No bills yet" action={<ButtonLink href="/pos" variant="secondary" size="sm">Open billing</ButtonLink>} />
        </Panel>
        {info && (
          <Panel title="System" action={<Badge tone="ok">Connected</Badge>}>
            <dl className="grid gap-2 px-4 py-3 text-sm">
              <div className="flex items-center gap-2 text-ink-2"><Database size={16} aria-hidden /> {info.version.split(' on ')[0]}</div>
              <div className="flex justify-between"><dt className="text-ink-2">Database updates applied</dt><dd className="tnum font-medium">{info.migrations ?? 'Managed by host'}</dd></div>
              <div className="flex justify-between"><dt className="text-ink-2">Signed in as</dt><dd className="font-medium">Admin</dd></div>
            </dl>
          </Panel>
        )}
      </div>
    </div>
  );
}
