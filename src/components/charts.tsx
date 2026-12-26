'use client';
// The two charts of the app: columns over time and ranked bars. One series each, so one brand colour and no legend.
import { useState } from 'react';
import { cn } from '@/components/ui';
import { ColourDot } from '@/components/colour-dot';
import { Thumb } from '@/components/thumb';
import { rupees } from '@/lib/money';

/** ₹1.5L, ₹20k, ₹500: short enough for an axis. */
const short = (paise: number) => { const r = paise / 100, a = Math.abs(r), n = (x: number) => String(Math.round(x * 100) / 100); return `${r < 0 ? '−' : ''}₹${a >= 1e7 ? `${n(a / 1e7)}Cr` : a >= 1e5 ? `${n(a / 1e5)}L` : a >= 1000 ? `${n(a / 1000)}k` : n(a)}`; };
/** Round steps (1, 2 or 5 × 10ⁿ rupees) that cover the values, always with zero. */
export function ticks(values: number[]): number[] {
  const lo = Math.min(0, ...values), hi = Math.max(0, ...values), rough = Math.max((hi - lo) / 4, 100), p = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((m) => m * p).find((s) => s >= rough)!, out: number[] = [];
  for (let v = Math.floor(lo / step) * step; v < hi + step; v += step) out.push(v);
  return out;
}

export interface Point { key: string; label: string; full: string; value: number }
export function ColumnChart({ points, label, empty }: { points: Point[]; label: string; empty: string }) {
  const [at, setAt] = useState<number | null>(null);
  if (points.every((p) => !p.value)) return <p className="px-4 py-16 text-center text-ink-2">{empty}</p>;
  const lines = ticks(points.map((p) => p.value)), lo = lines[0]!, span = lines.at(-1)! - lo, up = (v: number) => ((v - lo) / span) * 100, every = Math.ceil(points.length / 7), cur = at === null ? undefined : points[at];
  return (
    <figure className="px-4 pt-6 pb-4">
      <div className="relative ml-12 h-64" onPointerLeave={() => setAt(null)} aria-hidden>
        {lines.map((v) => <div key={v} className={cn('absolute inset-x-0 border-t', v === 0 ? 'border-line-strong' : 'border-line')} style={{ bottom: `${up(v)}%` }}><span className="tnum absolute top-0 right-full -translate-y-1/2 pr-2 text-xs text-ink-2">{short(v)}</span></div>)}
        <div className="absolute inset-0 flex">
          {points.map((p, i) => (
            <div key={p.key} className={cn('relative flex-1', at === i && 'bg-brand-50/70')} onPointerEnter={() => setAt(i)} onPointerDown={() => setAt(i)}>
              {p.value !== 0 && <div className={cn('absolute left-1/2 w-[calc(100%-2px)] max-w-10 -translate-x-1/2 sm:w-[70%]', p.value > 0 ? 'rounded-t-[4px]' : 'rounded-b-[4px]', at === i ? 'bg-brand-700' : 'bg-brand-500')} style={{ bottom: `${up(Math.min(0, p.value))}%`, height: `max(2px, ${(Math.abs(p.value) / span) * 100}%)` }} />}
            </div>
          ))}
        </div>
        {cur && at !== null && <div className="pointer-events-none absolute -top-5 z-10 rounded-md bg-ink px-2.5 py-1.5 text-xs whitespace-nowrap text-white shadow-pop" style={{ left: `${((at + 0.5) / points.length) * 100}%`, transform: `translateX(-${((at + 0.5) / points.length) * 100}%)` }}><span className="block opacity-80">{cur.full}</span><b className="tnum text-sm">{rupees(cur.value)}</b></div>}
      </div>
      <div className="mt-2 ml-12 flex text-xs text-ink-2" aria-hidden>{points.map((p, i) => <span key={p.key} className="relative h-4 flex-1">{i % every === 0 && <span className="absolute left-1/2 -translate-x-1/2 whitespace-nowrap">{p.label}</span>}</span>)}</div>
      <div className="sr-only"><table><caption>{label}</caption><tbody>{points.map((p) => <tr key={p.key}><th scope="row">{p.full}</th><td>{rupees(p.value)}</td></tr>)}</tbody></table></div>
    </figure>
  );
}

export interface Bar { key: string; name: string; value: number; text?: string; colour?: string; hint?: string; product?: { id: string; image: number | null } }
/** Name, bar and value in words, so nothing needs a hover. A minus is written and drawn in the error colour. */
export function RankedBars({ rows, label, empty }: { rows: Bar[]; label: string; empty: string }) {
  if (rows.every((r) => !r.value)) return <p className="px-4 py-16 text-center text-ink-2">{empty}</p>;
  const most = Math.max(...rows.map((r) => Math.abs(r.value)));
  return (
    <ol aria-label={label} className="grid gap-3.5 p-4">
      {rows.map((r) => (
        <li key={r.key} className="flex items-center gap-3">
          {r.product && <Thumb {...r.product} className="size-11" />}
          <div className="min-w-0 flex-1">
            <p className="flex items-baseline justify-between gap-3"><span className="flex min-w-0 items-center gap-2 font-medium">{r.colour && <ColourDot name={r.colour} className="size-4" />}<span className="truncate">{r.name}</span></span><span className={cn('tnum font-semibold whitespace-nowrap', r.value < 0 && 'text-err')}>{r.text ?? rupees(r.value)}</span></p>
            <div aria-hidden className="mt-1 h-2.5 rounded-r-[4px] bg-surface-3"><div className={cn('h-full rounded-r-[4px]', r.value < 0 ? 'bg-err' : 'bg-brand-500')} style={{ width: `max(2px, ${(Math.abs(r.value) / most) * 100}%)` }} /></div>
            {r.hint && <p className="mt-0.5 text-xs text-ink-2">{r.hint}</p>}
          </div>
        </li>
      ))}
    </ol>
  );
}
