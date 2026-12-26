import { titled } from '@/i18n/server';
import { z } from 'zod';
import { getDb } from '@/server/db';
import { requirePermission } from '@/server/auth/current-user';
import { can } from '@/server/auth/permissions';
import { listCategories, listProducts, productsById, shopSettings, stockSummary } from '@/server/services/products';
import { ProductsScreen } from './_components/products-screen';
import { readFilter, type Query } from './_lib/filter';

export const generateMetadata = titled('Products');
const PAGE = 25;

/** "?labels=<id>:<count>,<id>:<count>" from a purchase opens the label window (PUR-05). */
function readLabels(text: string | undefined) {
  const items = (text ?? '').split(',').slice(0, 500).map((t) => t.split(':')).filter(([id, n]) => z.uuid().safeParse(id).success && /^\d{1,7}$/.test(n ?? ''));
  return Object.fromEntries(items.map(([id, n]) => [id!, Math.min(9999, Math.max(1, Number(n)))]));
}

export default async function ProductsPage({ searchParams }: { searchParams: Promise<Query & { labels?: string; new?: string }> }) {
  const user = await requirePermission('product.view'), q = await searchParams, db = await getDb();
  const filter = readFilter(q), amounts = readLabels(typeof q.labels === 'string' ? q.labels : undefined);
  const [list, summary, categories, shop, labels] = await Promise.all([
    listProducts(db, user, filter, Number(q.page) || 1, PAGE), stockSummary(db, user), listCategories(db, user.businessId), shopSettings(db, user.businessId), productsById(db, user, Object.keys(amounts)),
  ]);
  const admin = can(user, 'product.manage'), add = typeof q.new === 'string' && /^\d{8,14}$/.test(q.new) ? q.new : undefined; // an unknown code scanned at the till
  return <ProductsScreen {...list} pageSize={PAGE} filter={filter} categories={categories} counts={{ active: summary.active, restock: summary.low + summary.out }} shop={shop}
    admin={admin} newBarcode={admin ? add : undefined} labels={labels.length ? { products: labels, amounts } : undefined} />;
}
