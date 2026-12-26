// Reusable building blocks (UI_UX_GUIDELINES §9). Plain Tailwind on our tokens — no component library needed (D-027).
import Link from 'next/link';
import type { ComponentProps, ReactNode } from 'react';
import { T } from '@/i18n/client';
import { CircleCheck, CircleExclamationPoint, Info, type LucideIcon } from 'lucide-react';

export const cn = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

// ── Button ─────────────────────────────────────────────────────
type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';
type Size = 'sm' | 'md' | 'lg' | 'xl';
const variants: Record<Variant, string> = {
  primary: 'bg-brand-500 text-white hover:bg-brand-600 border border-brand-500 hover:border-brand-600',
  secondary: 'bg-surface text-ink border border-line-strong hover:bg-surface-2',
  ghost: 'text-ink hover:bg-surface-2 border border-transparent',
  danger: 'bg-err text-white border border-err hover:brightness-95',
};
// phones get 40 px touch targets (H8); desktop keeps the compact sizes
const sizes: Record<Size, string> = { sm: 'h-10 md:h-7 px-2.5 text-sm gap-1.5', md: 'h-10 md:h-9 px-3.5 gap-2', lg: 'h-11 px-4 text-md gap-2', xl: 'h-13 px-5 text-md gap-2 font-semibold' };
const base = 'inline-flex items-center justify-center rounded-md font-medium whitespace-nowrap transition-colors disabled:opacity-40 disabled:cursor-not-allowed select-none';

export function buttonClass(variant: Variant = 'secondary', size: Size = 'md', extra?: string) {
  return cn(base, variants[variant], sizes[size], extra);
}
export function Button({ variant, size, className, type = 'button', ...p }: ComponentProps<'button'> & { variant?: Variant; size?: Size }) {
  return <button type={type} className={buttonClass(variant, size, className)} {...p} />;
}
export function ButtonLink({ variant, size, className, ...p }: ComponentProps<typeof Link> & { variant?: Variant; size?: Size }) {
  return <Link className={buttonClass(variant, size, className)} {...p} />;
}

// ── Form fields ────────────────────────────────────────────────
export const inputClass = 'h-10 w-full min-w-0 rounded-md border border-line-strong bg-surface px-3 text-md md:text-base text-ink outline-none transition-shadow focus:border-brand-500 focus:ring-2 focus:ring-brand-200 aria-invalid:border-err aria-invalid:ring-err-bg disabled:bg-surface-2';
export function Input({ className, ...p }: ComponentProps<'input'>) { return <input className={cn(inputClass, className)} {...p} />; }

export function Field({ label, hint, error, optional, htmlFor, children }: { label: string; hint?: string; error?: string; optional?: boolean; htmlFor: string; children: ReactNode }) {
  return (
    <div className="grid gap-1.5">
      <label htmlFor={htmlFor} className="text-sm font-medium text-ink">
        <T>{label}</T> {optional && <span className="font-normal text-ink-2"><T>(optional)</T></span>}
      </label>
      {children}
      {error ? (
        <p id={`${htmlFor}-error`} className="flex items-center gap-1.5 text-sm text-err"><CircleExclamationPoint size={14} aria-hidden /><T>{error}</T></p>
      ) : hint ? <p className="text-sm text-ink-2"><T>{hint}</T></p> : null}
    </div>
  );
}

// ── Badge (status: always icon dot + text, never colour alone) ──
type Tone = 'ok' | 'err' | 'warn' | 'info' | 'muted' | 'brand';
const tones: Record<Tone, string> = {
  ok: 'bg-ok-bg text-ok', err: 'bg-err-bg text-err', warn: 'bg-warn-bg text-warn', info: 'bg-info-bg text-info',
  muted: 'bg-surface-2 text-ink-2', brand: 'bg-brand-100 text-brand-700',
};
export function Badge({ tone = 'muted', children }: { tone?: Tone; children: ReactNode }) {
  return <span className={cn('inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-semibold', tones[tone])}><span aria-hidden className="size-1.5 rounded-full bg-current" />{children}</span>;
}

// ── Alert (inline message) ─────────────────────────────────────
const alertIcon: Record<'ok' | 'err' | 'info' | 'warn', LucideIcon> = { ok: CircleCheck, err: CircleExclamationPoint, warn: CircleExclamationPoint, info: Info };
export function Alert({ tone = 'info', children }: { tone?: 'ok' | 'err' | 'info' | 'warn'; children: ReactNode }) {
  const Icon = alertIcon[tone];
  return <div role={tone === 'err' ? 'alert' : 'status'} className={cn('flex items-start gap-2 rounded-md px-3 py-2.5 text-sm', tones[tone])}><Icon size={16} className="mt-0.5 shrink-0" aria-hidden /><div>{typeof children === 'string' ? <T>{children}</T> : children}</div></div>;
}

// ── Panel (bordered section, no shadow) ────────────────────────
export function Panel({ title, action, children, className }: { title?: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn('rounded-lg border border-line bg-surface', className)}>
      {title && <header className="flex items-center justify-between gap-3 border-b border-line px-4 py-3"><h2 className="text-md font-semibold">{title}</h2>{action}</header>}
      {children}
    </section>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="rounded-sm border border-line bg-surface-2 px-1.5 py-px font-sans text-xs font-semibold text-ink-2">{children}</kbd>;
}

export function EmptyState({ icon: Icon, title, children, action }: { icon: LucideIcon; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="grid justify-items-center gap-2 px-6 py-12 text-center">
      <span className="grid size-11 place-items-center rounded-full bg-brand-50 text-brand-600"><Icon size={22} aria-hidden /></span>
      <p className="text-md font-semibold">{title}</p>
      {children && <div className="max-w-md text-ink-2">{children}</div>}
      {action}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cn('animate-pulse rounded-sm bg-surface-3', className)} />;
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        {subtitle && <p className="text-sm text-ink-2">{subtitle}</p>}
        <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

// ── Tables, selects, tabs, figures ─────────────────────────────
/** A real <select>, drawn in our style by globals.css: the open list too, where the browser can (Chrome, Edge, Brave). */
export function Select({ className, ...p }: ComponentProps<'select'>) { return <select className={cn(inputClass, 'select', className)} {...p} />; }
export function Textarea({ className, ...p }: ComponentProps<'textarea'>) { return <textarea className={cn(inputClass, 'h-auto min-h-20 py-2', className)} {...p} />; }

/** Scrolls sideways inside itself on small screens, never the page. Hide secondary columns on phones with `hidden md:table-cell`. */
export function Table({ head, children, foot, label }: { head: ReactNode; children: ReactNode; foot?: ReactNode; label: string }) {
  return (
    <div className="relative overflow-x-auto">
      <table aria-label={label} className="w-full border-collapse text-left">
        <thead className="border-b border-line bg-surface-2"><tr>{head}</tr></thead>
        <tbody className="divide-y divide-line">{children}</tbody>
        {foot && <tfoot className="border-t border-line-strong bg-surface-2 font-semibold">{foot}</tfoot>}
      </table>
    </div>
  );
}
export function Th({ num, className, ...p }: ComponentProps<'th'> & { num?: boolean }) {
  return <th scope="col" className={cn('px-2 py-2.5 md:px-3 text-xs font-semibold tracking-wider whitespace-nowrap uppercase text-ink-2', num && 'text-right', className)} {...p} />;
}
export function Td({ num, className, ...p }: ComponentProps<'td'> & { num?: boolean }) {
  return <td className={cn('h-11 px-2 py-2 md:px-3', num && 'tnum text-right whitespace-nowrap', className)} {...p} />;
}

/** Filters live in the address, so Back, reload and sharing work. `params`: the other filters to keep. */
export function Pager({ page, pageSize, total, path, params }: { page: number; pageSize: number; total: number; path: string; params: Record<string, string | undefined> }) {
  const last = Math.max(1, Math.ceil(total / pageSize));
  if (last === 1) return null;
  const href = (n: number) => `${path}?${new URLSearchParams(Object.entries({ ...params, page: String(n) }).filter((e): e is [string, string] => !!e[1]))}`;
  return (
    <nav aria-label="Pages" className="flex items-center justify-between gap-3 border-t border-line px-4 py-2.5 text-sm text-ink-2">
      <span className="tnum">{(page - 1) * pageSize + 1}–{Math.min(total, page * pageSize)} <T>of</T> {total}</span>
      <span className="flex gap-2">
        {page > 1 && <ButtonLink size="sm" href={href(page - 1)}><T>Previous</T></ButtonLink>}
        {page < last && <ButtonLink size="sm" href={href(page + 1)}><T>Next</T></ButtonLink>}
      </span>
    </nav>
  );
}

export function Stat({ label, value, hint, tone, href }: { label: string; value: ReactNode; hint?: ReactNode; tone?: 'ok' | 'err'; href?: string }) {
  const body = <><p className="text-sm text-ink-2">{label}</p><p className={cn('tnum min-w-0 text-[18px] font-semibold tracking-tight wrap-anywhere md:text-xl', tone === 'ok' && 'text-ok', tone === 'err' && 'text-err')}>{value}</p>{hint && <p className="text-xs text-ink-2">{hint}</p>}</>;
  const box = 'grid content-start gap-1 rounded-lg border border-line bg-surface px-3 py-3.5 md:px-4';
  return href ? <Link href={href} className={cn(box, 'hover:border-line-strong')}>{body}</Link> : <div className={box}>{body}</div>;
}

export function Tabs({ items, current }: { items: { href: string; label: string }[]; current: string }) {
  return (
    <nav className="mb-4 flex gap-1 overflow-x-auto border-b border-line">
      {items.map((i) => <Link key={i.href} href={i.href} aria-current={i.href === current ? 'page' : undefined}
        className={cn('grid h-10 place-items-center border-b-2 px-3 font-medium whitespace-nowrap', i.href === current ? 'border-brand-500 text-brand-600' : 'border-transparent text-ink-2 hover:text-ink')}><T>{i.label}</T></Link>)}
    </nav>
  );
}
