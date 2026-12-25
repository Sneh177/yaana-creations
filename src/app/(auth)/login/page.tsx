import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getCurrentUser } from '@/server/auth/current-user';
import { LoginForm } from './login-form';

export const metadata: Metadata = { title: 'Sign in' };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  if (await getCurrentUser()) redirect('/dashboard');
  const { next } = await searchParams;
  return (
    // Direction B login: deep-brown dotted background, centred white card, stacked logo
    <main className="grid min-h-dvh place-items-center bg-brand-900 bg-[radial-gradient(rgba(197,165,114,.14)_1px,transparent_1px)] bg-[length:22px_22px] p-4">
      <div className="w-full max-w-[400px] rounded-lg bg-surface p-7 shadow-pop sm:p-8">
        <div className="mb-6 grid justify-items-center gap-4 text-center">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/logo-stacked.svg" alt="Yaana Creations" width={120} height={132} />
          <div>
            <h1 className="text-xl font-semibold">Sign in</h1>
            <p className="text-ink-2">to your shop’s billing</p>
          </div>
        </div>
        <LoginForm next={next} />
      </div>
    </main>
  );
}
