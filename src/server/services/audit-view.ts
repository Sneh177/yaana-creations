// Audit history in plain words (USR-04). Read only: audit rows are never changed.
import type { Db } from '@/server/db';
import { dayRange } from '@/lib/dates';

export const AUDIT_PAGE = 50;
const ACTIONS: Record<string, string> = {
  'party.create': 'Added a customer or supplier', 'party.update': 'Changed a customer or supplier', 'party.activate': 'Made a customer or supplier active', 'party.deactivate': 'Made a customer or supplier inactive',
  'settings.update': 'Changed settings', 'settings.logo': 'Changed the logo', 'settings.logo_remove': 'Removed the logo', 'product.image': 'Changed a product picture', 'settings.series': 'Changed document numbers',
  'account.create': 'Added a money account', 'account.rename': 'Renamed a money account', 'account.activate': 'Switched a money account on', 'account.deactivate': 'Switched a money account off', 'account.opening': 'Set an opening balance',
  'user.create': 'Added a user', 'user.reset_password': 'Reset a password', 'user.change_password': 'Changed their own password', 'user.activate': 'Switched a user on', 'user.deactivate': 'Switched a user off',
  'invoice.finalise': 'Made a bill', 'invoice.cancel': 'Cancelled a bill', 'invoice.discardHeld': 'Discarded a held bill', 'invoice.share': 'Shared a bill', 'invoice.share_revoke': 'Stopped sharing a bill', 'return.create': 'Made a sales return',
  'purchase.create': 'Added a purchase', 'purchase.cancel': 'Cancelled a purchase', 'purchase.return': 'Made a purchase return', 'payment.receive': 'Received money', 'payment.pay': 'Paid a supplier',
  'expense.create': 'Added an expense', 'expense.cancel': 'Cancelled an expense', 'stock.adjust': 'Adjusted stock', 'stock.value': 'Added a cost to stock that had none',
  'product.create': 'Added a product', 'product.update': 'Changed a product', 'product.price_change': 'Changed a price', 'category.create': 'Added a category', 'category.rename': 'Renamed a category',
  'setup.first_admin': 'Set up the shop', 'admin.recover': 'Recovered the Admin password', 'payment.cancel': 'Cancelled a payment',
};
// Every type audit() is given; the filter offers this list, because asking the log for its types reads all of it
const TYPES: Record<string, string> = {
  Party: 'Customers and suppliers', Settings: 'Settings', Account: 'Money accounts', User: 'Users', Invoice: 'Bills', SalesReturn: 'Sales returns', Purchase: 'Purchases', PurchaseReturn: 'Purchase returns',
  Payment: 'Payments', Expense: 'Expenses', Product: 'Products', Category: 'Categories',
};
const FIELDS: Record<string, string> = {
  gstin: 'GSTIN', gstRegistered: 'GST registered', stateCode: 'State code', groupInviteOk: 'Agreed to WhatsApp invitation', upiId: 'UPI ID', pricesIncludeTax: 'Prices include GST', roundOffEnabled: 'Round off',
  negativeStock: 'Selling below stock', staffCanEditPrice: 'Staff may change price', receiptFormat: 'Receipt size', autoPrint: 'Print automatically', invoiceFooter: 'Text under the bill', labelLayout: 'Label size',
  sessionIdleMinutes: 'Automatic sign-out (minutes)', whatsappGroupUrl: 'WhatsApp group link', next: 'Next number', bytes: 'File size (bytes)', gstRate: 'GST rate', hsn: 'HSN', sku: 'SKU', mrp: 'MRP',
};
const VALUES: Record<string, string> = {
  CUSTOMER: 'Customer', SUPPLIER: 'Supplier', ADMIN: 'Admin', STAFF: 'Billing Staff', FINAL: 'Final', CANCELLED: 'Cancelled', CASH: 'Cash', CARD: 'Card', BANK: 'Bank', ALLOW: 'Allow', WARN: 'Warn, then allow', BLOCK: 'Do not allow',
  THERMAL_58: '58 mm receipt', THERMAL_80: '80 mm receipt', DAMAGED: 'Damaged', LOST: 'Lost', FOUND: 'Found', COUNT_CORRECTION: 'Count correction',
};
const sentence = (s: string) => { const w = s.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[._-]+/g, ' ').trim().toLowerCase(); return w.charAt(0).toUpperCase() + w.slice(1); };
export const actionWords = (a: string) => ACTIONS[a] ?? sentence(a.includes('.') ? a.split('.').reverse().join(' ') : a);
export const typeWords = (t: string) => TYPES[t] ?? sentence(t);

const HIDDEN = /hash|token|password|secret/i; // e.g. the fingerprint of a used setup code
const words = (v: unknown): string => {
  if (v === null || v === undefined || v === '') return '—';
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (Array.isArray(v)) return v.map(words).join('; ');
  if (typeof v === 'object') return Object.entries(v).filter(([k]) => !HIDDEN.test(k)).map(([k, x]) => `${FIELDS[k] ?? sentence(k)}: ${words(x)}`).join(', ');
  return VALUES[String(v)] ?? String(v);
};
export interface Change { field: string; before: string | null; after: string | null }
/** One line per field; `before` is null when there was nothing to compare with. */
export function changes(before: unknown, after: unknown): Change[] {
  const obj = (x: unknown) => (x && typeof x === 'object' && !Array.isArray(x) ? (x as Record<string, unknown>) : x == null ? {} : { details: x });
  const b = obj(before), a = obj(after);
  return [...new Set([...Object.keys(b), ...Object.keys(a)])].filter((k) => !HIDDEN.test(k))
    .map((k) => ({ field: FIELDS[k] ?? sentence(k), before: k in b ? words(b[k]) : null, after: k in a ? words(a[k]) : null }));
}

export interface AuditFilter { from?: string; to?: string; userId?: string; type?: string; page?: number }
export async function listAudit(db: Db, businessId: string, f: AuditFilter) {
  const where = {
    businessId, ...(f.userId && { userId: f.userId }), ...(f.type && { entityType: f.type }),
    ...((f.from || f.to) && { at: dayRange(f.from ?? '2000-01-01', f.to ?? '2999-12-30') }),
  };
  const page = Math.max(1, f.page ?? 1);
  const [total, rows] = await Promise.all([
    db.auditLog.count({ where }),
    db.auditLog.findMany({ where, orderBy: { id: 'desc' }, skip: (page - 1) * AUDIT_PAGE, take: AUDIT_PAGE, include: { user: { select: { name: true } } } }),
  ]);
  return { total, rows: rows.map((r) => ({ id: String(r.id), at: r.at, who: r.user?.name ?? 'System', what: actionWords(r.action), type: typeWords(r.entityType), changes: changes(r.before, r.after) })) };
}
/** Choices for the filters: people of the shop and the types that occur. */
export async function auditFilters(db: Db, businessId: string) {
  const users = await db.user.findMany({ where: { businessId }, orderBy: { name: 'asc' }, select: { id: true, name: true } });
  return { users, types: Object.entries(TYPES).map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label)) };
}
