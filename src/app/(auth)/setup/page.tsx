import { notFound } from 'next/navigation';
import { getDb } from '@/server/db';
import { isAvailable } from '@/server/auth/setup-service';
import { AuthCard } from '../auth-card';
import { SetupForm } from './setup-form';
import { getTr, titled } from '@/i18n/server';

export const generateMetadata = titled('Set up your shop');
export const dynamic = 'force-dynamic';

// 404 unless SETUP_TOKEN is set (≥ 32 characters), unused, and no user exists yet (H9).
export default async function SetupPage() {
  const tr = await getTr();
  if (!(await isAvailable(await getDb(), 'setup'))) notFound();
  return (
    <AuthCard title={tr('Set up your shop')} subtitle={tr('Create the first Admin account')} wide>
      <SetupForm />
    </AuthCard>
  );
}
