'use client';
// Sizes and colours of a new product, both optional, and how many pieces of each (D-054). Each one is saved as a product with its own barcode.
import { useState } from 'react';
import { Check, Plus } from 'lucide-react';
import { Button, cn, Field, Input, inputClass, Select } from '@/components/ui';
import { ColourDot } from '@/components/colour-dot';
import { COLOURS, colourText, SIZE_TYPES, sizeText, type SizeType } from '../_lib/rules';
import { useTr } from '@/i18n/client';

export interface Picked { type: SizeType | ''; sizes: string[]; colours: string[]; stock: Record<string, string> }
export const NONE_PICKED: Picked = { type: '', sizes: [], colours: [], stock: {} };
export const stockKey = (size: string, colour: string) => `${colour}|${size}`;
/** Every size of every colour. Empty when nothing is ticked. */
export const combos = (p: Picked) => (p.sizes.length + p.colours.length ? (p.colours.length ? p.colours : ['']).flatMap((colour) => (p.sizes.length ? p.sizes : ['']).map((size) => ({ size, colour }))) : []);

export function VariantFields({ value: v, onChange }: { value: Picked; onChange: (v: Picked) => void }) {
  const tr = useTr();
  return (
    <div className="grid gap-4 border-t border-line pt-4">
      <Field label={tr('Size type')} optional htmlFor="p-size-type">
        <Select id="p-size-type" value={v.type} onChange={(e) => { const type = e.target.value as Picked['type']; onChange({ ...v, type, sizes: type === 'free' ? ['Free size'] : [] }); }}>
          <option value="">{tr('No size')}</option>{Object.entries(SIZE_TYPES).map(([id, t]) => <option key={id} value={id}>{tr(t.label)}</option>)}
        </Select>
      </Field>
      {v.type && v.type !== 'free' && <Chips key={v.type} label={tr('Sizes you have')} add={tr('Other size')} options={SIZE_TYPES[v.type].sizes} tidy={sizeText} value={v.sizes} max={20} onChange={(sizes) => onChange({ ...v, sizes })} />}
      <Chips label={tr('Colours')} optional dots add={tr('Other colour')} options={COLOURS} tidy={colourText} value={v.colours} max={30} onChange={(colours) => onChange({ ...v, colours })} />
    </div>
  );
}

/** Tap to choose. `single`: one at most. `dots`: the names are colours. */
export function Chips({ label, optional, dots, single, add, options, tidy, value, max, onChange }: { label: string; optional?: boolean; dots?: boolean; single?: boolean; add: string; options: readonly string[]; tidy: (s: string) => string; value: string[]; max: number; onChange: (v: string[]) => void }) {
  const tr = useTr();
  const [own, setOwn] = useState<string[]>(() => value.filter((x) => !options.includes(x))), [text, setText] = useState('');
  const all = [...options, ...own];
  const pick = (list: string[]) => onChange(all.concat(list).filter((x, i, a) => a.indexOf(x) === i && list.includes(x))); // in the order shown
  const add1 = (t: string) => pick(single ? [t] : [...value, t]);
  const addOwn = () => { const t = tidy(text); if (!t) return; if (!all.includes(t)) setOwn([...own, t]); add1(t); setText(''); };
  return (
    <fieldset>
      <legend className="mb-1.5 text-sm font-medium">{label} {optional && <span className="font-normal text-ink-2">{tr('(optional)')}</span>}</legend>
      <div className="flex flex-wrap gap-2">
        {all.map((o) => { const on = value.includes(o); return (
          <button key={o} type="button" aria-pressed={on} onClick={() => (on ? pick(value.filter((x) => x !== o)) : add1(o))}
            className={cn('inline-flex h-10 min-w-11 items-center justify-center gap-2 border px-3', dots ? 'rounded-full pl-2.5' : 'rounded-md', on ? 'border-brand-500 bg-brand-50 font-semibold text-brand-700' : 'border-line-strong bg-surface hover:bg-surface-2')}>{dots && <ColourDot name={o} />}{tr(o)}{on && <Check size={14} aria-hidden />}</button>
        ); })}
      </div>
      <div className="mt-2 flex max-w-72 gap-2">
        {dots && text.trim() && <ColourDot name={tidy(text)} className="size-10 rounded-md" />}
        <Input aria-label={add} placeholder={add} autoComplete="off" maxLength={max} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') addOwn(); }} />
        <Button className="h-10" disabled={!text.trim()} onClick={addOwn}><Plus size={16} aria-hidden />{tr('Add')}</Button>
      </div>
    </fieldset>
  );
}

/** Pieces in hand: one row per colour, one box per size. */
export function VariantStock({ value: v, onChange, error }: { value: Picked; onChange: (v: Picked) => void; error?: string }) {
  const tr = useTr();
  const list = combos(v), rows = v.colours.length ? v.colours : [''];
  return (
    <fieldset aria-describedby={error ? 'p-stock-error' : undefined}>
      <legend className="mb-1.5 text-sm font-medium">{tr('Opening stock of each')} <span className="font-normal text-ink-2">{tr('(optional)')}</span></legend>
      <div className="grid gap-3">
        {rows.map((colour) => (
          <div key={colour} className="rounded-md border border-line p-3">
            {colour && <p className="mb-2 flex items-center gap-2 font-medium"><ColourDot name={colour} />{tr(colour)}</p>}
            <div className="flex flex-wrap gap-2.5">
              {list.filter((c) => c.colour === colour).map(({ size }) => { const key = stockKey(size, colour); return (
                <label key={key} className="grid w-20 gap-1 text-sm text-ink-2"><span>{size ? tr(size) : tr('Quantity')}</span>
                  <input id={key === stockKey(list[0]!.size, list[0]!.colour) ? 'p-stock' : undefined} aria-label={tr(`Stock of ${[colour, size].filter(Boolean).join(', ')}`)} inputMode="decimal" autoComplete="off" className={cn(inputClass, 'tnum text-right')} value={v.stock[key] ?? ''} onChange={(e) => onChange({ ...v, stock: { ...v.stock, [key]: e.target.value } })} /></label>
              ); })}
            </div>
          </div>
        ))}
      </div>
      {error && <p id="p-stock-error" role="alert" className="mt-1.5 text-sm text-err">{tr(error)}</p>}
      <p className="mt-2 text-sm text-ink-2">{tr(`This adds ${list.length} products. Each gets its own barcode by itself.`)}</p>
    </fieldset>
  );
}
