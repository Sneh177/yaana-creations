// Stock history of one product: every movement with its document and the balance after it (STK-04).
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { History } from 'lucide-react';
import { z } from 'zod';
import { ButtonLink, EmptyState, PageHeader, Pager, Panel, Table, Td, Th } from '@/components/ui';
import { fmtDateTime } from '@/lib/dates';
import { qty, rupees } from '@/lib/money';
import { getDb } from '@/server/db';
import { requirePermission } from '@/server/auth/current-user';
import { can } from '@/server/auth/permissions';
import { productsById } from '@/server/services/products';
import { stockHistory } from '@/server/services/stock-admin';
import { AdjustButton } from '../adjust-dialog';
import { getTr, titled } from '@/i18n/server';

export const generateMetadata = titled('Stock history');
const PAGE = 50;

export default async function StockHistoryPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ page?: string }> }) {
  const tr = await getTr();
  const user = await requirePermission('product.view'), { id } = await params, db = await getDb();
  const product = z.uuid().safeParse(id).success ? (await productsById(db, user, [id]))[0] : undefined;
  if (!product) notFound();
  const { rows, total, page } = await stockHistory(db, user, id, Number((await searchParams).page) || 1, PAGE), withCost = can(user, 'cost.view');
  return (
    <div className="mx-auto max-w-[1280px]">
      <PageHeader title={product.name} subtitle={tr(`Stock history · ${qty(product.stock)} ${product.unit} in hand`)} actions={<>
        <ButtonLink href="/stock">{tr('Back to stock')}</ButtonLink>
        {can(user, 'stock.adjust') && <AdjustButton product={{ id: product.id, name: product.name, unit: product.unit, stock: product.stock }} />}</>} />
      <Panel>
        {rows.length === 0 ? <EmptyState icon={History} title={tr('No stock movements yet')}>{tr('Purchases, sales and adjustments of this product appear here.')}</EmptyState> : (
          <Table label={tr('Stock history')} head={<><Th>{tr('Date')}</Th><Th>{tr('What')}</Th><Th className="hidden md:table-cell">{tr('Document')}</Th><Th num>{tr('Quantity')}</Th><Th num>{tr('Balance')}</Th>{withCost && <Th num className="hidden md:table-cell">{tr('Value at cost')}</Th>}</>}>
            {rows.map((r) => {
              const doc = r.doc && (r.doc.href ? <Link className="text-brand-600 underline-offset-2 hover:underline" href={r.doc.href} prefetch={false}>{r.doc.number}</Link> : r.doc.number);
              return (
                <tr key={r.id}><Td>{fmtDateTime(r.date)}</Td><Td>{tr(r.type)}{r.note && <span className="block text-sm text-ink-2">{r.note}</span>}{doc && <span className="block text-sm md:hidden">{doc}</span>}</Td>
                  <Td className="hidden md:table-cell">{doc}</Td><Td num className="font-semibold">{r.qty > 0 && '+'}{qty(r.qty)}</Td><Td num>{qty(r.balance)}</Td>{withCost && <Td num className="hidden md:table-cell">{r.cost && rupees(r.cost.value)}</Td>}</tr>
              );
            })}
          </Table>
        )}
        <Pager page={page} pageSize={PAGE} total={total} path={`/stock/${id}`} params={{}} />
      </Panel>
    </div>
  );
}
