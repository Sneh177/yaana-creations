import { Badge } from '@/components/ui';
import { T } from '@/i18n/client';
import type { PurchaseStatus } from '@/server/services/purchases';

const S = { CANCELLED: ['err', 'Cancelled'], RETURNED: ['muted', 'Returned'], PAID: ['ok', 'Paid'], PART: ['warn', 'Part paid'], DUE: ['warn', 'To pay'] } as const;
export const StatusBadge = ({ status }: { status: PurchaseStatus }) => <Badge tone={S[status][0]}><T>{S[status][1]}</T></Badge>;
