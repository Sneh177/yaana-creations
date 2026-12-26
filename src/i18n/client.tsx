'use client';
// Language for the browser. The dictionary comes from the root layout, and only when it is needed.
import { createContext, useContext, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { cn } from '@/components/ui';
import { LANG_COOKIE, translator, type Dict, type Lang } from './translate';

const Ctx = createContext<Dict | null>(null);
export const LangProvider = ({ dict, children }: { dict: Dict | null; children: ReactNode }) => <Ctx value={dict}>{children}</Ctx>;
export const useLang = (): Lang => (useContext(Ctx) ? 'gu' : 'en');
export const useTr = () => translator(useContext(Ctx));
/** For shared pieces that server and client screens both use: translates a plain text, leaves anything else alone. */
export function T({ children }: { children: ReactNode }) { const tr = useTr(); return typeof children === 'string' ? tr(children) : children; }

export function LanguageSwitch({ className }: { className?: string }) {
  const lang = useLang(), router = useRouter();
  const choose = (l: Lang) => { document.cookie = `${LANG_COOKIE}=${l}; path=/; max-age=31536000; samesite=lax`; router.refresh(); };
  return (
    <div role="group" aria-label="Language / ભાષા" className={cn('flex rounded-md border border-line-strong p-0.5', className)}>
      {([['en', 'English'], ['gu', 'ગુજરાતી']] as const).map(([l, name]) => (
        <button key={l} type="button" lang={l} aria-pressed={lang === l} onClick={() => choose(l)} className={cn('h-9 rounded-[4px] px-2.5 text-sm font-medium md:h-7', lang === l ? 'bg-brand-500 text-white' : 'text-ink-2 hover:bg-surface-2')}>{name}</button>
      ))}
    </div>
  );
}
