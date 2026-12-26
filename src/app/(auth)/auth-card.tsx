import type { ReactNode } from 'react';
import { LanguageSwitch } from '@/i18n/client';
import { getTr } from '@/i18n/server';

/** Direction B sign-in layout: deep-brown dotted background, centred white card, the owner’s round logo. */
export async function AuthCard({ title, subtitle, wide, children }: { title: string; subtitle: string; wide?: boolean; children: ReactNode }) {
  const tr = await getTr();
  return (
    <main className="grid min-h-dvh place-items-center bg-brand-900 bg-[radial-gradient(rgba(197,165,114,.14)_1px,transparent_1px)] bg-[length:22px_22px] p-4">
      <div className={`w-full ${wide ? 'max-w-[480px]' : 'max-w-[400px]'} rounded-lg bg-surface p-7 shadow-pop sm:p-8`}>
        <LanguageSwitch className="mb-5 ml-auto w-fit" />
        <div className="mb-6 grid justify-items-center gap-4 text-center">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/logo-round.webp" alt={tr('Yana Creations')} width={200} height={200} />
          <div>
            <h1 className="text-xl font-semibold">{title}</h1>
            <p className="text-ink-2">{subtitle}</p>
          </div>
        </div>
        {children}
      </div>
    </main>
  );
}
