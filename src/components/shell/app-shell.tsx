'use client';
// Direction B layout: deep-brown sidebar (collapsible; icon rail on Billing), compact header, drawer nav on phones.
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import {
  Banknote, ChartColumn, Layers, LayoutGrid, LogOut, Menu, Package, PanelLeftClose, PanelLeftOpen, ReceiptText,
  ScanBarcode, Settings2, ShoppingBag, Truck, UserCog, Users, Wallet, X, type LucideIcon,
} from 'lucide-react';
import { cn } from '@/components/ui';
import type { IconName, NavGroup } from './nav';

const ICONS: Record<IconName, LucideIcon> = {
  pos: ScanBarcode, dashboard: LayoutGrid, invoices: ReceiptText, products: Package, stock: Layers, purchases: ShoppingBag,
  customers: Users, suppliers: Truck, payments: Wallet, expenses: Banknote, reports: ChartColumn, settings: Settings2, users: UserCog,
};

interface Props {
  groups: NavGroup[];
  user: { name: string; role: 'ADMIN' | 'STAFF' };
  businessName: string;
  logout: () => Promise<void>;
  children: ReactNode;
}

export function AppShell({ groups, user, businessName, logout, children }: Props) {
  const pathname = usePathname();
  const router = useRouter();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const onPos = pathname.startsWith('/pos');
  const rail = collapsed || onPos; // Billing gets the most room: sidebar folds to icons automatically

  useEffect(() => { setCollapsed(localStorage.getItem('yc-sidebar') === 'collapsed'); }, []);
  useEffect(() => { setMobileOpen(false); }, [pathname]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'F1') { e.preventDefault(); router.push('/pos'); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [router]);

  const toggle = () => setCollapsed((c) => { localStorage.setItem('yc-sidebar', c ? 'open' : 'collapsed'); return !c; });
  const current = groups.flatMap((g) => g.items).find((i) => pathname === i.href || pathname.startsWith(i.href + '/'));
  const initials = user.name.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();

  const nav = (asRail: boolean) => (
    <nav aria-label="Main navigation" className="flex-1 overflow-y-auto px-2.5 py-3">
      {groups.map((g) => (
        <div key={g.label} className="mb-3">
          {asRail ? <div className="mx-2 my-2 h-px bg-side-line" aria-hidden /> : <p className="px-2.5 pb-1.5 text-xs font-semibold tracking-wider text-side-ink-2 uppercase">{g.label}</p>}
          {g.items.map((i) => {
            const Icon = ICONS[i.icon];
            const active = current?.href === i.href;
            return (
              <Link key={i.href} href={i.href} aria-current={active ? 'page' : undefined} title={asRail ? i.label : undefined}
                className={cn('relative flex h-10 items-center gap-3 rounded-md px-2.5 text-[14px] font-medium text-side-ink transition-colors hover:bg-side-hover',
                  active && 'bg-side-active text-white before:absolute before:top-2 before:bottom-2 before:-left-2.5 before:w-[3px] before:rounded-r before:bg-brand-300',
                  asRail && 'justify-center px-0')}>
                <Icon size={20} strokeWidth={1.75} aria-hidden className={active ? 'text-brand-300' : ''} />
                {asRail ? <span className="sr-only">{i.label}</span> : <span className="flex-1">{i.label}</span>}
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
      {!asRail && <div className="min-w-0 flex-1 leading-tight"><p className="truncate text-sm font-semibold text-white">{user.name}</p><p className="text-xs text-side-ink-2">{user.role === 'ADMIN' ? 'Admin' : 'Billing Staff'}</p></div>}
      <form action={logout}>
        <button type="submit" title="Sign out" aria-label="Sign out" className="grid size-9 place-items-center rounded-md text-side-ink-2 hover:bg-side-hover hover:text-white"><LogOut size={18} /></button>
      </form>
    </div>
  );

  return (
    <div className="flex h-dvh">
      {/* Desktop sidebar */}
      <aside className={cn('hidden shrink-0 flex-col bg-brand-900 transition-[width] duration-150 md:flex', rail ? 'w-rail' : 'w-sidebar')}>
        <div className={cn('flex h-header items-center border-b border-side-line', rail ? 'justify-center' : 'justify-between px-4')}>
          <Link href="/dashboard" aria-label="Yaana Creations — dashboard">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {rail ? <img src="/brand/symbol-dark.svg" alt="" width={36} height={36} /> : <img src="/brand/logo-horizontal-dark.svg" alt="Yaana Creations" width={134} height={52} />}
          </Link>
        </div>
        {nav(rail)}
        {!onPos && (
          <button onClick={toggle} className={cn('mx-2.5 mb-2 flex h-9 items-center gap-3 rounded-md px-2.5 text-sm text-side-ink-2 hover:bg-side-hover hover:text-white', rail && 'justify-center px-0')} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}>
            {collapsed ? <PanelLeftOpen size={18} /> : <><PanelLeftClose size={18} /> Collapse</>}
          </button>
        )}
        {footer(rail)}
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 md:hidden">
          <button className="absolute inset-0 bg-[rgba(36,28,20,.45)]" aria-label="Close menu" onClick={() => setMobileOpen(false)} />
          <aside className="relative flex h-full w-[min(280px,85vw)] flex-col bg-brand-900">
            <div className="flex h-header items-center justify-between border-b border-side-line px-4">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/brand/logo-horizontal-dark.svg" alt="Yaana Creations" width={134} height={52} />
              <button onClick={() => setMobileOpen(false)} aria-label="Close menu" className="grid size-9 place-items-center rounded-md text-side-ink hover:bg-side-hover"><X size={20} /></button>
            </div>
            {nav(false)}
            {footer(false)}
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-header shrink-0 items-center gap-3 border-b border-line bg-surface px-4 md:px-6">
          <button onClick={() => setMobileOpen(true)} aria-label="Open menu" className="grid size-9 place-items-center rounded-md hover:bg-surface-2 md:hidden"><Menu size={20} /></button>
          <h1 className="text-lg font-semibold">{current?.label ?? 'Yaana Creations'}</h1>
          <span className="hidden truncate text-sm text-ink-2 sm:inline">· {businessName}</span>
        </header>
        <main id="main" className={cn('min-h-0 flex-1 overflow-y-auto', onPos ? '' : 'p-4 md:p-6')}>{children}</main>
      </div>
    </div>
  );
}
