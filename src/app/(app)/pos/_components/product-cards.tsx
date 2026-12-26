'use client';
// Every product as a card: picture, name, MRP and selling price. The search box above narrows a long list; a scan does not need the cards.
import { useState } from 'react';
import { Button, cn } from '@/components/ui';
import { Thumb } from '@/components/thumb';
import { qty, rupees } from '@/lib/money';
import type { SellableProduct } from '@/server/services/catalog';
import { useTr } from '@/i18n/client';

const STEP = 60; // shops with thousands of products: the browser draws them bit by bit
export function ProductCards({ products, onPick }: { products: SellableProduct[]; onPick: (p: SellableProduct) => void }) {
  const tr = useTr();
  const [shown, setShown] = useState(STEP);
  return (
    <>
      <ul aria-label={tr('All products')} className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
        {products.slice(0, shown).map((p) => (
          <li key={p.id}>
            <button type="button" onClick={() => onPick(p)} className="grid h-full w-full content-start overflow-hidden rounded-lg border border-line bg-surface text-left transition-colors hover:border-brand-500">
              <Thumb id={p.id} image={p.image} className="aspect-[4/3] w-full rounded-none border-0 border-b" />
              <span className="grid gap-0.5 p-2.5">
                <span className="line-clamp-2 font-medium">{p.name}</span>
                <span className="tnum flex flex-wrap items-baseline gap-x-2"><b className="text-md font-semibold">{rupees(p.price)}</b>{p.mrp !== null && p.mrp > p.price && <s className="text-sm text-ink-2"><span className="sr-only">{tr('MRP')} </span>{rupees(p.mrp)}</s>}</span>
                <span className={cn('tnum text-xs', p.stock > 0 ? 'text-ink-2' : 'font-semibold text-err')}>{p.stock > 0 ? tr(`${qty(p.stock)} ${p.unit} in stock`) : tr('Out of stock')}</span>
              </span>
            </button>
          </li>
        ))}
      </ul>
      {products.length > shown && <div className="mt-4 text-center"><Button onClick={() => setShown((n) => n + STEP)}>{tr('Show more products')}</Button></div>}
    </>
  );
}
