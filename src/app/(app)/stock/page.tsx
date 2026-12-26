import { titled } from '@/i18n/server';
import { getDb } from '@/server/db';
import { requirePermission } from '@/server/auth/current-user';
import { can } from '@/server/auth/permissions';
import { listStock, stockSummary } from '@/server/services/products';
import { readFilter, type Query } from '../products/_lib/filter';
import { StockScreen } from './stock-screen';

export const generateMetadata = titled('Stock');
const PAGE = 25;

export default async function StockPage({ searchParams }: { searchParams: Promise<Query> }) {
  const user = await requirePermission('product.view'), q = await searchParams, db = await getDb(), filter = readFilter(q);
  const [list, summary] = await Promise.all([listStock(db, user, filter, Number(q.page) || 1, PAGE), stockSummary(db, user)]);
  return <StockScreen {...list} pageSize={PAGE} filter={filter} summary={summary} canAdjust={can(user, 'stock.adjust')} />;
}
