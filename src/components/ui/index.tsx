// Reusable building blocks (UI_UX_GUIDELINES §9). Plain Tailwind on our tokens — no component library needed (D-027).
import Link from 'next/link';
import type { ComponentProps, ReactNode } from 'react';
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
const sizes: Record<Size, string> = { sm: 'h-7 px-2.5 text-sm gap-1.5', md: 'h-9 px-3.5 gap-2', lg: 'h-11 px-4 text-md gap-2', xl: 'h-13 px-5 text-md gap-2 font-semibold' };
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
export const inputClass = 'h-10 w-full rounded-md border border-line-strong bg-surface px-3 text-base text-ink outline-none transition-shadow focus:border-brand-500 focus:ring-2 focus:ring-brand-200 aria-invalid:border-err aria-invalid:ring-err-bg disabled:bg-surface-2';
export function Input({ className, ...p }: ComponentProps<'input'>) { return <input className={cn(inputClass, className)} {...p} />; }

export function Field({ label, hint, error, optional, htmlFor, children }: { label: string; hint?: string; error?: string; optional?: boolean; htmlFor: string; children: ReactNode }) {
  return (
    <div className="grid gap-1.5">
      <label htmlFor={htmlFor} className="text-sm font-medium text-ink">
        {label} {optional && <span className="font-normal text-ink-2">(optional)</span>}
      </label>
      {children}
      {error ? (
        <p id={`${htmlFor}-error`} className="flex items-center gap-1.5 text-sm text-err"><CircleExclamationPoint size={14} aria-hidden />{error}</p>
      ) : hint ? <p className="text-sm text-ink-2">{hint}</p> : null}
    </div>
  );
}

// ── Badge (status: always icon dot + text, never colour alone) ──
type Tone = 'ok' | 'err' | 'warn' | 'info' | 'muted' | 'brand';
const tones: Record<Tone, string> = {
  ok: 'bg-ok-bg text-ok', err: 'bg-err-bg text-err', warn: 'bg-warn-bg text-warn', info: 'bg-info-bg text-info',
  muted: 'bg-surface-3 text-ink-2', brand: 'bg-brand-100 text-brand-700',
};
export function Badge({ tone = 'muted', children }: { tone?: Tone; children: ReactNode }) {
  return <span className={cn('inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-semibold', tones[tone])}><span aria-hidden className="size-1.5 rounded-full bg-current" />{children}</span>;
}

// ── Alert (inline message) ─────────────────────────────────────
const alertIcon: Record<'ok' | 'err' | 'info' | 'warn', LucideIcon> = { ok: CircleCheck, err: CircleExclamationPoint, warn: CircleExclamationPoint, info: Info };
export function Alert({ tone = 'info', children }: { tone?: 'ok' | 'err' | 'info' | 'warn'; children: ReactNode }) {
  const Icon = alertIcon[tone];
  return <div role={tone === 'err' ? 'alert' : 'status'} className={cn('flex items-start gap-2 rounded-md px-3 py-2.5 text-sm', tones[tone])}><Icon size={16} className="mt-0.5 shrink-0" aria-hidden /><div>{children}</div></div>;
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
