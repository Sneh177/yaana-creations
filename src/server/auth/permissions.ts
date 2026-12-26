// The one permissions table (PRODUCT_REQUIREMENTS §3). Server code calls can(); screens use it only to hide things.
import type { Role } from '@/generated/prisma/enums';

export type Action =
  | 'pos.use' | 'invoice.view' | 'invoice.cancel' | 'invoice.editPrice'
  | 'return.create' | 'customer.manage' | 'payment.receive'
  | 'product.view' | 'product.manage' | 'stock.adjust' | 'label.print'
  | 'purchase.manage' | 'supplier.manage' | 'payment.pay' | 'expense.manage'
  | 'dashboard.full' | 'report.all' | 'report.ownSales'
  | 'cost.view' // purchase cost, stock value, profit, margin (D-028)
  | 'settings.manage' | 'user.manage' | 'audit.view';

const BOTH: Role[] = ['ADMIN', 'STAFF'];
const ADMIN: Role[] = ['ADMIN'];

const TABLE: Record<Action, Role[]> = {
  'pos.use': BOTH, 'invoice.view': BOTH, 'invoice.cancel': ADMIN, 'invoice.editPrice': ADMIN, // staff: business setting, see below
  'return.create': BOTH, 'customer.manage': BOTH, 'payment.receive': BOTH,
  'product.view': BOTH, 'label.print': BOTH, 'product.manage': ADMIN, 'stock.adjust': ADMIN,
  'purchase.manage': ADMIN, 'supplier.manage': ADMIN, 'payment.pay': ADMIN, 'expense.manage': ADMIN,
  'dashboard.full': ADMIN, 'report.all': ADMIN, 'report.ownSales': BOTH,
  'cost.view': ADMIN,
  'settings.manage': ADMIN, 'user.manage': ADMIN, 'audit.view': ADMIN,
};

export interface PermissionSubject { role: Role; business?: { staffCanEditPrice: boolean } }

export function can(user: PermissionSubject, action: Action): boolean {
  if (action === 'invoice.editPrice' && user.role === 'STAFF') return user.business?.staffCanEditPrice === true;
  return TABLE[action].includes(user.role);
}
