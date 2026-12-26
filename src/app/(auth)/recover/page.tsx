import { notFound } from 'next/navigation';
import { getDb } from '@/server/db';
import { isAvailable } from '@/server/auth/setup-service';
import { AuthCard } from '../auth-card';
import { RecoverForm } from './recover-form';
import { getTr, titled } from '@/i18n/server';

export const generateMetadata = titled('Admin recovery');
export const dynamic = 'force-dynamic';

// 404 unless ADMIN_RECOVERY_TOKEN is set (≥ 32 characters), unused, and an active Admin exists (H9).
export default async function RecoverPage() {
  const tr = await getTr();
  if (!(await isAvailable(await getDb(), 'recover'))) notFound();
  return (
    <AuthCard title={tr('Admin recovery')} subtitle={tr('Set a new Admin password')}>
      <RecoverForm />
    </AuthCard>
  );
}
