// Navigation (UI_UX_GUIDELINES §6). Each item names the permission needed; the layout filters by the signed-in role.
import type { Action } from '@/server/auth/permissions';

export type IconName = 'pos' | 'dashboard' | 'invoices' | 'products' | 'stock' | 'purchases' | 'customers' | 'suppliers' | 'payments' | 'expenses' | 'reports' | 'settings' | 'users' | 'audit';
export interface NavItem { href: string; label: string; icon: IconName; action: Action; key?: string }
export interface NavGroup { label: string; items: NavItem[] }

export const NAV: NavGroup[] = [
  { label: 'Daily', items: [
    { href: '/pos', label: 'Billing', icon: 'pos', action: 'pos.use', key: 'F1' },
    { href: '/dashboard', label: 'Dashboard', icon: 'dashboard', action: 'pos.use' },
    { href: '/invoices', label: 'Sales & invoices', icon: 'invoices', action: 'invoice.view' },
  ] },
  { label: 'Stock', items: [
    { href: '/products', label: 'Products', icon: 'products', action: 'product.view' },
    { href: '/stock', label: 'Stock', icon: 'stock', action: 'product.view' },
    { href: '/purchases', label: 'Purchases', icon: 'purchases', action: 'purchase.manage' },
  ] },
  { label: 'Parties & money', items: [
    { href: '/customers', label: 'Customers', icon: 'customers', action: 'customer.manage' },
    { href: '/suppliers', label: 'Suppliers', icon: 'suppliers', action: 'supplier.manage' },
    { href: '/payments', label: 'Payments', icon: 'payments', action: 'payment.receive' },
    { href: '/expenses', label: 'Expenses', icon: 'expenses', action: 'expense.manage' },
    { href: '/reports', label: 'Reports & profit', icon: 'reports', action: 'report.ownSales' },
  ] },
  { label: 'Admin', items: [
    { href: '/settings', label: 'Settings', icon: 'settings', action: 'settings.manage' },
    { href: '/users', label: 'Users', icon: 'users', action: 'user.manage' },
    { href: '/audit', label: 'History', icon: 'audit', action: 'audit.view' },
  ] },
];
