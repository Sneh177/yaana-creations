'use client';
// Direction B layout: deep-brown sidebar (collapsible; icon rail on Billing), compact header, drawer nav on phones.
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Banknote, ChartColumn, Layers, LayoutGrid, LogOut, Menu, Package, PanelLeftClose, PanelLeftOpen, ReceiptText,
  History, ScanBarcode, Settings2, ShoppingBag, Truck, UserCog, Users, Wallet, X, type LucideIcon,
} from 'lucide-react';
import { cn } from '@/components/ui';
import type { IconName, NavGroup } from './nav';
import { LanguageSwitch, useTr } from '@/i18n/client';

const ICONS: Record<IconName, LucideIcon> = {
  pos: ScanBarcode, dashboard: LayoutGrid, invoices: ReceiptText, products: Package, stock: Layers, purchases: ShoppingBag,
  customers: Users, suppliers: Truck, payments: Wallet, expenses: Banknote, reports: ChartColumn, settings: Settings2, users: UserCog, audit: History,
};

interface Props {
  groups: NavGroup[];
  user: { name: string; role: 'ADMIN' | 'STAFF' };
  logout: () => Promise<void>;
  children: ReactNode;
}

export function AppShell({ groups, user, logout, children }: Props) {
  const tr = useTr();
  const pathname = usePathname();
  const router = useRouter();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const menuRef = useRef<HTMLDialogElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const onPos = pathname.startsWith('/pos');
  const rail = collapsed || onPos; // Billing gets the most room: sidebar folds to icons automatically

  useEffect(() => { setCollapsed(localStorage.getItem('yc-sidebar') === 'collapsed'); }, []);
  useEffect(() => { setMobileOpen(false); }, [pathname]);
  // Phone menu is a native modal <dialog> (H8): Esc closes it, focus stays inside, the page behind is inert
  useEffect(() => {
    const d = menuRef.current;
    if (!d) return;
    if (mobileOpen && !d.open) d.showModal(); else if (!mobileOpen && d.open) d.close();
  }, [mobileOpen]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'F1') { e.preventDefault(); router.push('/pos'); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [router]);

  const toggle = () => setCollapsed((c) => { localStorage.setItem('yc-sidebar', c ? 'open' : 'collapsed'); return !c; });
  const current = groups.flatMap((g) => g.items).find((i) => pathname === i.href || pathname.startsWith(i.href + '/'));
  const initials = user.name.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();

  const nav = (asRail: boolean) => (
    <nav aria-label={tr('Main navigation')} className="flex-1 overflow-y-auto px-2.5 py-3">
      {groups.map((g) => (
        <div key={g.label} className="mb-3">
          {asRail ? <div className="mx-2 my-2 h-px bg-side-line" aria-hidden /> : <p className="px-2.5 pb-1.5 text-xs font-semibold tracking-wider text-side-ink-2 uppercase">{tr(g.label)}</p>}
          {g.items.map((i) => {
            const Icon = ICONS[i.icon];
            const active = current?.href === i.href;
            return (
              <Link key={i.href} href={i.href} aria-current={active ? 'page' : undefined} title={asRail ? tr(i.label) : undefined}
                className={cn('relative flex h-10 items-center gap-3 rounded-md px-2.5 text-[14px] font-medium text-side-ink transition-colors hover:bg-side-hover',
                  active && 'bg-side-active text-white before:absolute before:top-2 before:bottom-2 before:-left-2.5 before:w-[3px] before:rounded-r before:bg-brand-300',
                  asRail && 'justify-center px-0')}>
                <Icon size={20} strokeWidth={1.75} aria-hidden className={active ? 'text-brand-300' : ''} />
                {asRail ? <span className="sr-only">{tr(i.label)}</span> : <span className="flex-1">{tr(i.label)}</span>}
                {!asRail && i.key && <span className="rounded-sm border border-side-line px-1.5 text-xs text-side-ink-2">{i.key}</span>}
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );

  const footer = (asRail: boolean) => (
    <div className={cn('flex items-center gap-2.5 border-t border-side-line p-3', asRail && 'flex-col')}>
      <span className="grid size-9 shrink-0 place-items-center rounded-full bg-brand-300 text-sm font-semibold text-brand-900" aria-hidden>{initials}</span>
      {!asRail && (
        <Link href="/settings/password" title={tr('Change my password')} className="min-w-0 flex-1 rounded-md leading-tight hover:underline">
          <span className="block truncate text-sm font-semibold text-white">{user.name}</span>
          <span className="block text-xs text-side-ink-2">{user.role === 'ADMIN' ? tr('Admin') : tr('Billing Staff')}<span className="sr-only">{tr('. Change my password')}</span></span>
        </Link>
      )}
      <form action={logout}>
        <button type="submit" title={tr('Sign out')} aria-label={tr('Sign out')} className="grid size-10 md:size-9 place-items-center rounded-md text-side-ink-2 hover:bg-side-hover hover:text-white"><LogOut size={18} /></button>
      </form>
    </div>
  );

  return (
    <div className="flex h-dvh print:block print:h-auto">
      {/* Desktop sidebar */}
      <aside className={cn('on-dark hidden shrink-0 flex-col bg-brand-900 transition-[width] duration-150 md:flex md:print:hidden', rail ? 'w-rail' : 'w-sidebar')}>
        <div className={cn('flex h-header items-center border-b border-side-line', rail ? 'justify-center' : 'justify-between px-4')}>
          <Link href="/dashboard" aria-label={tr('Yana Creations — dashboard')}>
            <Brand small={rail} />
          </Link>
        </div>
        {nav(rail)}
        {!onPos && (
          <button onClick={toggle} className={cn('mx-2.5 mb-2 flex h-9 items-center gap-3 rounded-md px-2.5 text-sm text-side-ink-2 hover:bg-side-hover hover:text-white', rail && 'justify-center px-0')} aria-label={collapsed ? tr('Expand sidebar') : tr('Collapse sidebar')}>
            {collapsed ? <PanelLeftOpen size={18} /> : <><PanelLeftClose size={18} /> {tr('Collapse')}</>}
          </button>
        )}
        {footer(rail)}
      </aside>

      {/* Phone menu */}
      <dialog ref={menuRef} aria-label={tr('Menu')} onClose={() => { setMobileOpen(false); menuButton.current?.focus(); }}
        onClick={(e) => { if (e.target === e.currentTarget) setMobileOpen(false); }}
        className="on-dark m-0 h-dvh max-h-none w-[min(280px,85vw)] max-w-none bg-brand-900 p-0 backdrop:bg-[rgba(36,28,20,.45)] md:hidden">
        <div className="flex h-full flex-col">
          <div className="flex h-header items-center justify-between border-b border-side-line px-4">
            <Brand />
            <button onClick={() => setMobileOpen(false)} aria-label={tr('Close menu')} className="grid size-10 place-items-center rounded-md text-side-ink hover:bg-side-hover"><X size={20} /></button>
          </div>
          {nav(false)}
          {footer(false)}
        </div>
      </dialog>

      <div className="flex min-w-0 flex-1 flex-col print:block">
        <header className="flex h-header shrink-0 items-center gap-3 border-b border-line bg-surface px-4 print:hidden md:px-6">
          <button ref={menuButton} onClick={() => setMobileOpen(true)} aria-label={tr('Open menu')} aria-haspopup="dialog" className="grid size-10 place-items-center rounded-md hover:bg-surface-2 md:hidden"><Menu size={20} /></button>
          <h1 className="min-w-0 flex-1 truncate text-lg font-semibold">{current ? tr(current.label) : 'Yana Creations'}</h1>
          <LanguageSwitch />
        </header>
        <main id="main" className={cn('relative min-h-0 flex-1 overflow-y-auto print:overflow-visible', onPos ? '' : 'p-4 md:p-6 print:p-0 md:print:p-0')}>{children}</main>
      </div>
    </div>
  );
}

/** The YC sign of the owner's logo, and the name beside it where there is room. The picture itself is too fine for this size. */
/* eslint-disable @next/next/no-img-element */
const Brand = ({ small }: { small?: boolean }) => (
  <span className="flex items-center gap-2.5"><img src="/brand/sign-round.png" alt="" width={small ? 40 : 46} height={small ? 40 : 46} />{!small && <img src="/brand/wordmark-dark.svg" alt="Yana Creations" width={91} height={44} />}</span>
);
