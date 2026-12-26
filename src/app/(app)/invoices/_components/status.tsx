import { Badge } from '@/components/ui';
import { T } from '@/i18n/client';
import type { BillStatus } from '@/server/services/billing';

export const STATUS: Record<BillStatus, [string, 'ok' | 'warn' | 'err' | 'muted']> = { PAID: ['Paid', 'ok'], PARTLY: ['Partly paid', 'warn'], UNPAID: ['Unpaid', 'err'], CANCELLED: ['Cancelled', 'muted'] };
export const StatusBadge = ({ status }: { status: BillStatus }) => <Badge tone={STATUS[status][1]}><T>{STATUS[status][0]}</T></Badge>;
export const MODE_TEXT = { CASH: 'Cash', UPI: 'UPI', CARD: 'Card', BANK: 'Bank' } as const;
