'use client';
// Shared find boxes: a product by scan or name (POS, purchases) and a customer/supplier by name or phone.
import { useEffect, useId, useRef, useState, type KeyboardEvent, type Ref } from 'react';
import { Search } from 'lucide-react';
import { cn, inputClass } from '@/components/ui';
import { qty, rupees } from '@/lib/money';
import type { PartyHit, SellableProduct } from '@/server/services/catalog';
import { findParties } from '@/server/actions/lookups';
import { useTr } from '@/i18n/client';

/** UPC-A and the same code sent as EAN-13 (leading 0) are one barcode. */
const key = (c: string) => (/^\d{12}$/.test(c) ? `0${c}` : c.toLowerCase());
export const findByCode = (list: SellableProduct[], code: string) => {
  const k = key(code.trim());
  return k ? list.find((p) => (p.barcode && key(p.barcode) === k) || (p.sku && p.sku.toLowerCase() === k)) : undefined;
};
export function searchProducts(list: SellableProduct[], text: string, take = 8) {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  return words.length ? list.filter((p) => { const hay = `${p.name} ${p.sku} ${p.barcode}`.toLowerCase(); return words.every((w) => hay.includes(w)); }).slice(0, take) : [];
}

interface ListProps<T> { items: T[]; render: (t: T) => React.ReactNode; onPick: (t: T) => void; text: string; setText: (s: string) => void; label: string; placeholder: string; inputRef?: Ref<HTMLInputElement>; onEnter?: (text: string) => boolean; autoFocus?: boolean; className?: string }
function Combo<T extends { id: string }>({ items, render, onPick, text, setText, label, placeholder, inputRef, onEnter, autoFocus, className }: ListProps<T>) {
  const [at, setAt] = useState(0), [open, setOpen] = useState(false), id = useId();
  const show = open && items.length > 0, cur = Math.min(at, items.length - 1);
  const pick = (t: T) => { onPick(t); setOpen(false); setAt(0); };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown' && show) { e.preventDefault(); setAt(Math.min(cur + 1, items.length - 1)); }
    else if (e.key === 'ArrowUp' && show) { e.preventDefault(); setAt(Math.max(cur - 1, 0)); }
    else if (e.key === 'Escape' && show) { e.preventDefault(); e.stopPropagation(); setOpen(false); }
    else if (e.key === 'Enter') { if (onEnter?.(text)) { e.preventDefault(); setOpen(false); } else if (show) { e.preventDefault(); pick(items[cur]!); } else if (text) e.preventDefault(); }
  };
  return (
    <div className={cn('relative', className)}>
      <Search size={18} aria-hidden className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-ink-2" />
      <input ref={inputRef} value={text} autoFocus={autoFocus} autoComplete="off" role="combobox" aria-expanded={show} aria-controls={id} aria-label={label} placeholder={placeholder}
        aria-activedescendant={show ? `${id}-${cur}` : undefined} onChange={(e) => { setText(e.target.value); setOpen(true); setAt(0); }} onFocus={() => setOpen(true)} onBlur={() => setOpen(false)} onKeyDown={onKeyDown} className={cn(inputClass, 'pl-10')} />
      {show && (
        <ul id={id} role="listbox" className="absolute inset-x-0 top-full z-30 mt-1 max-h-80 overflow-y-auto rounded-lg border border-line bg-surface py-1 shadow-pop">
          {items.map((t, i) => (
            <li key={t.id} id={`${id}-${i}`} role="option" aria-selected={i === cur} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(t)}
              className={cn('flex min-h-11 cursor-pointer items-center justify-between gap-3 px-3 py-1.5', i === cur ? 'bg-brand-50' : 'hover:bg-surface-2')}>{render(t)}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Enter on an exact barcode/SKU picks it at once; an unknown code calls onUnknown. Empties itself after every pick, ready for the next scan. */
export function ProductPicker({ products, onPick, onUnknown, ...p }: { products: SellableProduct[]; onPick: (p: SellableProduct) => void; onUnknown?: (code: string) => void; inputRef?: Ref<HTMLInputElement>; autoFocus?: boolean; label?: string; className?: string }) {
  const tr = useTr();
  const [text, setText] = useState('');
  const pick = (x: SellableProduct) => { setText(''); onPick(x); };
  return <Combo {...p} label={p.label ?? tr('Scan or search a product')} placeholder={tr('Scan barcode, or type a name or SKU')} text={text} setText={setText} items={searchProducts(products, text)} onPick={pick}
    onEnter={(t) => { const x = findByCode(products, t); if (x) { pick(x); return true; } if (/^\d{8,14}$/.test(t.trim())) { setText(''); onUnknown?.(t.trim()); return true; } return false; }}
    render={(x) => <><span className="min-w-0"><span className="block truncate font-medium">{x.name}</span><span className="text-xs text-ink-2">{[x.sku || x.barcode, tr(`${qty(x.stock)} ${x.unit} in stock`)].filter(Boolean).join(' · ')}</span></span><span className="tnum font-semibold">{rupees(x.price)}</span></>} />;
}

export function PartyPicker({ kind, onPick, ...p }: { kind: 'CUSTOMER' | 'SUPPLIER'; onPick: (p: PartyHit) => void; inputRef?: Ref<HTMLInputElement>; autoFocus?: boolean; className?: string }) {
  const tr = useTr();
  const [text, setText] = useState(''), [items, setItems] = useState<PartyHit[]>([]), latest = useRef(0);
  useEffect(() => {
    const n = ++latest.current;
    const t = setTimeout(async () => { const r = text.trim() ? await findParties({ kind, text }) : null; if (n === latest.current) setItems(r?.ok ? r.data : []); }, 200);
    return () => clearTimeout(t);
  }, [text, kind]);
  const word = kind === 'CUSTOMER' ? 'customer' : 'supplier';
  return <Combo {...p} label={tr(`Find a ${word}`)} placeholder={tr(`Find a ${word} by name or phone`)} text={text} setText={setText} items={items} onPick={(x) => { setText(''); setItems([]); onPick(x); }}
    render={(x) => <><span className="min-w-0"><span className="block truncate font-medium">{x.name}</span><span className="text-xs text-ink-2">{x.phone}</span></span>{x.balance !== 0 && <span className="tnum text-sm text-ink-2">{tr(`${rupees(x.balance)} due`)}</span>}</>} />;
}
