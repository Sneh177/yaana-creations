import { ShieldBan } from 'lucide-react';
import { ButtonLink, EmptyState, Panel } from '@/components/ui';
import { getTr, titled } from '@/i18n/server';

export const generateMetadata = titled('Not allowed');

export default async function NotAllowed() {
  const tr = await getTr();
  return (
    <div className="mx-auto max-w-xl pt-8">
      <Panel>
        <EmptyState icon={ShieldBan} title={tr('You don’t have access to this page')}
          action={<ButtonLink href="/dashboard" variant="secondary">{tr('Go to dashboard')}</ButtonLink>}>{tr('This part of Yaana is for the shop Admin. Ask your Admin if you need it.')}</EmptyState>
      </Panel>
    </div>
  );
}
