import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/server/auth/current-user';
import { AuthCard } from '../auth-card';
import { LoginForm } from './login-form';
import { getTr, titled } from '@/i18n/server';

export const generateMetadata = titled('Sign in');

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const tr = await getTr();
  if (await getCurrentUser()) redirect('/dashboard');
  const { next } = await searchParams;
  return (
    <AuthCard title={tr('Sign in')} subtitle={tr('to your shop’s billing')}>
      <LoginForm next={next} />
    </AuthCard>
  );
}
