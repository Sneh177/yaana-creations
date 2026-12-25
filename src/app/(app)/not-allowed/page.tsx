import type { Metadata } from 'next';
import { ShieldBan } from 'lucide-react';
import { ButtonLink, EmptyState, Panel } from '@/components/ui';

export const metadata: Metadata = { title: 'Not allowed' };

export default function NotAllowed() {
  return (
    <div className="mx-auto max-w-xl pt-8">
      <Panel>
        <EmptyState icon={ShieldBan} title="You don’t have access to this page"
          action={<ButtonLink href="/dashboard" variant="secondary">Go to dashboard</ButtonLink>}>
          This part of Yaana is for the shop Admin. Ask your Admin if you need it.
        </EmptyState>
      </Panel>
    </div>
  );
}
