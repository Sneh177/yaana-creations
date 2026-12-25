// Navigation (UI_UX_GUIDELINES §6). Each item names the permission needed; the layout filters by the signed-in role.
import type { Action } from '@/server/auth/permissions';

export type IconName = 'pos' | 'dashboard' | 'invoices' | 'products' | 'stock' | 'purchases' | 'customers' | 'suppliers' | 'payments' | 'expenses' | 'reports' | 'settings' | 'users';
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
  ] },
];

/** Module pages that exist as routes but are built in later phases (shown as an honest "coming" state, not fake data). */
export const MODULES: Record<string, { title: string; action: Action; phase: number; what: string }> = {
  pos: { title: 'Billing', action: 'pos.use', phase: 7, what: 'Scan or search products, take cash, UPI, card or credit, print or share the bill.' },
  invoices: { title: 'Sales & invoices', action: 'invoice.view', phase: 7, what: 'Every bill, with print, PDF, WhatsApp, returns and (Admin) cancel.' },
  products: { title: 'Products', action: 'product.view', phase: 6, what: 'Add and edit products, barcodes, prices, GST rate and opening stock; print labels.' },
  stock: { title: 'Stock', action: 'product.view', phase: 6, what: 'Current stock, low-stock list, stock in/out history and adjustments.' },
  purchases: { title: 'Purchases', action: 'purchase.manage', phase: 8, what: 'Supplier bills that add stock and update average cost, and purchase returns.' },
  customers: { title: 'Customers', action: 'customer.manage', phase: 6, what: 'Customer details, balances and payment history.' },
  suppliers: { title: 'Suppliers', action: 'supplier.manage', phase: 6, what: 'Supplier details and what you owe them.' },
  payments: { title: 'Payments', action: 'payment.receive', phase: 8, what: 'Money received from customers and paid to suppliers; outstanding balances.' },
  expenses: { title: 'Expenses', action: 'expense.manage', phase: 8, what: 'Rent, salary, electricity and other costs, for net profit.' },
  reports: { title: 'Reports & profit', action: 'report.ownSales', phase: 8, what: 'Sales, purchases, stock, GST summary and profit & loss, with CSV export.' },
  settings: { title: 'Settings', action: 'settings.manage', phase: 6, what: 'Shop details, GST, invoice numbering, printing and staff permissions.' },
  users: { title: 'Users', action: 'user.manage', phase: 6, what: 'Add Billing Staff, reset passwords and deactivate accounts.' },
};
