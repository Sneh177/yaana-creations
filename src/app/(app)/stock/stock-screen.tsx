'use client';
// Stock overview: what is in hand, what is running low, and (Admin only) what it is worth (STK-01, STK-05, STK-07).
import Link from 'next/link';
import { useState } from 'react';
import { CircleCheck, History, Search, SlidersHorizontal } from 'lucide-react';
import { cn, EmptyState, inputClass, PageHeader, Pager, Panel } from '@/components/ui';
import { qty, rupees } from '@/lib/money';
import type { stockSummary } from '@/server/services/products';
import { StatusBadge } from '../products/_components/parts';
import { useFilters } from '../products/_components/use-filters';
import { filterParams } from '../products/_lib/filter';
import { stockValue, type Filter, type ProductView } from '../products/_lib/rules';
import { AdjustDialog } from './adjust-dialog';
import { useTr } from '@/i18n/client';

interface Props { rows: ProductView[]; total: number; page: number; pageSize: number; filter: Filter; summary: Awaited<ReturnType<typeof stockSummary>>; canAdjust: boolean }

export function StockScreen({ rows, total, page, pageSize, filter, summary, canAdjust }: Props) {
  const tr = useTr();
  const { text, setText, setFilter } = useFilters('/stock', filter);
  const [adjust, setAdjust] = useState<ProductView | null>(null);
  const cost = summary.cost;
  const tiles = [{ id: 'active', label: 'All products', value: summary.active }, { id: 'low', label: 'Low stock', value: summary.low }, { id: 'out', label: 'Out of stock', value: summary.out }] as const;
  const th = 'px-3 py-2.5 text-xs font-semibold tracking-wider uppercase text-ink-2';
  const icon = 'grid size-10 place-items-center rounded-md text-ink-2 hover:bg-surface-2 hover:text-ink';

  return (
    <div className="mx-auto max-w-[1280px]">
      <PageHeader title={tr('Stock')} subtitle={tr('What you have, and what to reorder')} />
      <div className={cn('mb-4 grid grid-cols-3 gap-2 sm:gap-4', cost && 'md:grid-cols-4')}>
        {tiles.map((t) => (
          <button key={t.id} aria-pressed={filter.show === t.id} onClick={() => setFilter({ show: t.id })} className={cn('rounded-lg border bg-surface px-3 py-3 text-left hover:bg-surface-2 sm:px-4', filter.show === t.id ? 'border-brand-500 ring-1 ring-brand-500' : 'border-line')}>
            <span className="block text-sm text-ink-2">{tr(t.label)}</span><span className="tnum text-xl font-semibold">{t.value}</span>
          </button>
        ))}
        {cost && <div className="col-span-3 rounded-lg border border-line bg-surface px-4 py-3 md:col-span-1">
          <p className="text-sm text-ink-2">{tr('Stock value at cost')}</p><p className="tnum text-xl font-semibold">{rupees(cost.value)}</p>
          {cost.missing > 0 && <p className="text-sm text-warn">{tr(`${cost.missing} ${cost.missing === 1 ? 'product has' : 'products have'} no cost and ${cost.missing === 1 ? 'is' : 'are'} not counted`)}</p>}
        </div>}
      </div>
      <Panel>
        <div className="border-b border-line p-3"><div className="relative">
          <Search size={16} aria-hidden className="pointer-events-none absolute top-3 left-3 text-ink-2" />
          <input type="search" aria-label={tr('Search stock')} placeholder={tr('Name, SKU, or scan a barcode')} autoComplete="off" className={cn(inputClass, 'pl-9')} value={text} onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.select(); /* the next scan replaces this one */ }} />
        </div></div>
        {rows.length === 0 ? <EmptyState icon={CircleCheck} title={filter.text ? tr('No products match') : filter.show === 'active' ? tr('No products yet') : tr('Nothing to reorder here')} /> : (
          <table className="w-full">
            <thead className="border-b border-line bg-bg"><tr>
              <th className={cn(th, 'text-left')}>{tr('Product')}</th><th className={cn(th, 'text-right')}>{tr('In hand')}</th><th className={cn(th, 'hidden text-right sm:table-cell')}>{tr('Alert at')}</th>
              {cost && <th className={cn(th, 'hidden text-right md:table-cell')}>{tr('Value at cost')}</th>}<th className={cn(th, 'hidden text-left sm:table-cell')}>{tr('Status')}</th><th className="pr-2"><span className="sr-only">{tr('Actions')}</span></th>
            </tr></thead>
            <tbody className="divide-y divide-line">{rows.map((p) => { const v = stockValue(p); return (
              <tr key={p.id} className="hover:bg-bg">
                <td className="px-3 py-2.5"><p className="font-semibold">{p.name}</p><p className="text-sm text-ink-2">{p.category}</p><p className="mt-1 sm:hidden"><StatusBadge product={p} /></p></td>
                <td className="tnum px-3 text-right font-semibold whitespace-nowrap">{qty(p.stock)} <span className="text-sm font-normal text-ink-2">{tr(p.unit)}</span></td>
                <td className="tnum hidden px-3 text-right sm:table-cell">{qty(p.low)}</td>
                {cost && <td className="tnum hidden px-3 text-right md:table-cell">{v === null ? <span className="text-sm text-warn">{tr('No cost')}</span> : rupees(v)}</td>}
                <td className="hidden px-3 whitespace-nowrap sm:table-cell"><StatusBadge product={p} /></td>
                <td className="pr-2"><div className="flex flex-col justify-end sm:flex-row">
                  <Link className={icon} href={`/stock/${p.id}`} aria-label={tr(`Stock history of ${p.name}`)} title={tr('Stock history')}><History size={16} aria-hidden /></Link>
                  {canAdjust && <button className={icon} aria-label={tr(`Adjust stock of ${p.name}`)} title={tr('Adjust stock')} onClick={() => setAdjust(p)}><SlidersHorizontal size={16} aria-hidden /></button>}
                </div></td>
              </tr>
            ); })}</tbody>
          </table>
        )}
        <Pager page={page} pageSize={pageSize} total={total} path="/stock" params={filterParams(filter)} />
      </Panel>
      {adjust && <AdjustDialog product={adjust} onClose={() => setAdjust(null)} />}
    </div>
  );
}
