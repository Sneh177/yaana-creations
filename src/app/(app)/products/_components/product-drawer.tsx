'use client';
// Add or edit a product (PRD-01, PRD-02) with the live margin preview (M8, Admin only — this drawer is never shown to staff).
import { useRef, useState, type ComponentProps, type FormEvent } from 'react';
import { Barcode, Camera, Tag } from 'lucide-react';
import { Alert, Button, Field, Input, Select } from '@/components/ui';
import { parsePaise, parseQty, percent, plainPaise, plainQty, rupees } from '@/lib/money';
import type { Result } from '@/server/errors';
import { createProduct, createVariants, issueBarcode, updateProduct } from '@/server/actions/products';
import {
  baseName, checkProduct, COLOURS, colourText, customerPays, EMPTY, GST_RATES, isRetailBarcode, margin, MAX_VARIANTS, unitCost, UNITS,
  type Field as FieldName, type ProductView, type RawProduct, type ShopSettings,
} from '../_lib/rules';
import { CameraScan } from './camera-scan';
import { PictureField } from './picture-field';
import { BarcodeImage, Drawer } from './parts';
import { Chips, combos, NONE_PICKED, stockKey, VariantFields, VariantStock, type Picked } from './variant-fields';
import { useTr } from '@/i18n/client';

const toRaw = (p: ProductView): RawProduct => ({
  name: baseName(p), size: p.size, colour: p.colour, category: p.category, unit: p.unit, barcode: p.barcode, sku: p.sku, hsn: p.hsn, gst: String(p.gst / 100), price: plainPaise(p.price),
  purchase: p.cost?.purchase ? plainPaise(p.cost.purchase) : '', mrp: p.mrp === null ? '' : plainPaise(p.mrp), stock: plainQty(p.stock), low: plainQty(p.low),
});

const NEW = '+new';
interface Props { product?: ProductView; barcode?: string; categories: string[]; shop: ShopSettings; onSave: (list: ProductView[], print: boolean) => void; onPrint: (p: ProductView) => void; onClose: () => void }

export function ProductDrawer({ product, barcode = '', categories, shop, onSave, onPrint, onClose }: Props) {
  const tr = useTr();
  const [start] = useState<RawProduct>(() => (product ? toRaw(product) : { ...EMPTY, barcode }));
  const [raw, setRaw] = useState(start);
  const [active, setActive] = useState(product?.active ?? true);
  const [errors, setErrors] = useState<Partial<Record<FieldName, string>>>({});
  const [ask, setAsk] = useState<'zero' | 'discard' | null>(null);
  const [camera, setCamera] = useState(false), [newCategory, setNewCategory] = useState(false);
  const [picture, setPicture] = useState<Blob | null | undefined>(); // undefined: not touched, null: remove it
  const [id] = useState(() => product?.id ?? crypto.randomUUID()); // the same id on a retry, so nothing is added twice
  const [picked, setPickedState] = useState<Picked>(NONE_PICKED), ids = useRef(new Map<string, string>()); // ids: one per size and colour, kept for a retry
  const setPicked = (p: Picked) => { setPickedState(p); setErrors((e) => ({ ...e, stock: undefined, purchase: undefined })); setAsk(null); setFailed(''); };
  const list = combos(picked), many = list.length > 1; // one size or colour is saved like any product and may keep its printed barcode
  const thenPrint = useRef(false); // labels show what is saved, so changes are saved first
  const [busy, setBusy] = useState(false), [failed, setFailed] = useState('');

  const set = (f: FieldName, v: string) => { setRaw((r) => ({ ...r, [f]: v })); setErrors((e) => ({ ...e, [f]: undefined })); setAsk(null); setFailed(''); };
  const dirty = picture !== undefined || list.length > 0 || active !== (product?.active ?? true) || (Object.keys(raw) as FieldName[]).some((f) => raw[f] !== start[f]);
  const close = () => (dirty ? setAsk('discard') : onClose()); // only the Discard button loses changes, never a second Esc

  const price = parsePaise(raw.price), mrp = parsePaise(raw.mrp), gst = Number(raw.gst) * 100;
  const avg4 = product?.cost?.avg4 ?? 0;
  const cost = unitCost({ purchase: parsePaise(raw.purchase) ?? 0, avg4 });
  const pays = price === null ? null : customerPays(price, gst, shop);

  const show = (found: Partial<Record<FieldName, string>>) => {
    setErrors(found);
    const first = (Object.keys(found) as FieldName[])[0];
    if (first) document.getElementById(`p-${first}`)?.focus();
    return !!first;
  };
  async function run<T>(call: () => Promise<Result<T>>, done: (data: T) => void) {
    setBusy(true); setFailed('');
    try {
      const r = await call();
      if (r.ok) done(r.data); else { setAsk(null); if (!show(r.fieldErrors ?? {})) setFailed(r.message); }
    } catch { setAsk(null); setFailed('No connection. Please try again.'); } finally { setBusy(false); }
  }
  /** The picture goes up after the product is saved. If that fails, Save can be pressed again: the same id never adds a second product. */
  async function withPicture(r: Result<ProductView[]>): Promise<Result<ProductView[]>> {
    if (!r.ok || picture === undefined) return r;
    const sent = (await (await fetch(`/products/${r.data[0]!.id}/image`, picture ? { method: 'POST', body: picture } : { method: 'DELETE' })).json()) as Result<null>;
    return sent.ok ? r : sent;
  }
  function save(e?: FormEvent) {
    e?.preventDefault();
    if (busy) return;
    if (e) thenPrint.current = false;
    // Stock is changed only through stock movements, so an existing product keeps its quantity.
    const one = { ...raw, ...(!product && list[0]), ...(product && { stock: '' }) };
    if (many && list.length > MAX_VARIANTS) return setFailed(`Add up to ${MAX_VARIANTS} at a time.`);
    const variants = many ? list.map((v) => ({ ...v, stock: picked.stock[stockKey(v.size, v.colour)] ?? '' })) : [];
    const checks = (many ? variants.map((v) => ({ ...raw, ...v, barcode: '', sku: '' })) : [one]).map((r) => checkProduct(r, [])); // the server also looks for the same SKU or barcode
    const values = checks[0]!.values;
    if (show(Object.assign({}, ...checks.map((c) => c.errors)))) return;
    if (values.price === 0 && ask !== 'zero') { setAsk('zero'); return; }
    const idOf = (key: string) => { if (!ids.current.has(key)) ids.current.set(key, crypto.randomUUID()); return ids.current.get(key)!; };
    void run(() => (many ? createVariants({ raw, active, variants: variants.map((v) => ({ ...v, id: idOf(stockKey(v.size, v.colour)) })) })
      : (product ? updateProduct : createProduct)({ id, raw: one, active }).then((r) => (r.ok ? { ...r, data: [r.data] } : r))).then(withPicture), (saved) => onSave(saved, thenPrint.current));
  }

  const props = (f: FieldName) => ({ id: `p-${f}`, value: raw[f], 'aria-invalid': !!errors[f], 'aria-describedby': errors[f] ? `p-${f}-error` : undefined });
  const input = (f: FieldName, p: ComponentProps<'input'> = {}) => <Input autoComplete="off" {...props(f)} onChange={(e) => set(f, e.target.value)} {...p} />;
  const number = { inputMode: 'decimal' as const, className: 'tnum text-right' };

  return (
    <Drawer title={product ? tr('Edit product') : tr('Add product')} onClose={close} footer={
      ask === 'discard' ? (
        <div key="discard" role="alert" className="flex flex-wrap items-center justify-between gap-2"><span className="text-sm">{tr('Close without saving your changes?')}</span>
          <span className="flex gap-2"><Button autoFocus onClick={() => setAsk(null)}>{tr('Keep editing')}</Button><Button variant="danger" onClick={onClose}>{tr('Discard changes')}</Button></span></div>
      ) : ask === 'zero' ? (
        <div key="zero" role="alert" className="flex flex-wrap items-center justify-between gap-2"><span className="text-sm">{tr('Save with price ₹0? It will be free on the bill.')}</span>
          <span className="flex gap-2"><Button autoFocus onClick={() => { setAsk(null); document.getElementById('p-price')?.focus(); }}>{tr('Change price')}</Button><Button variant="primary" disabled={busy} onClick={() => save()}>{tr('Save at ₹0')}</Button></span></div>
      ) : (
        <div className="grid gap-2">{failed && <Alert tone="err">{failed}</Alert>}<div className="flex justify-end gap-2"><Button onClick={close}>{tr('Cancel')}</Button><Button type="submit" form="product-form" variant="primary" disabled={busy}>{busy ? tr('Saving…') : tr('Save product')}</Button></div></div>
      )
    }>
      {/* Scanners press Enter after the code; in any box that must not save the form. */}
      <form id="product-form" onSubmit={save} noValidate className="grid gap-4" onKeyDown={(e) => { if (e.key === 'Enter' && e.target instanceof HTMLInputElement) e.preventDefault(); }}>
        <Field label={tr('Product name')} htmlFor="p-name" error={errors.name}>{input('name', { placeholder: tr('e.g. Cotton Kurta') })}</Field>
        <PictureField product={product} value={picture} onChange={setPicture} />
        <div className="grid grid-cols-2 items-start gap-4">
          <Field label={tr('Category')} optional htmlFor="p-category" error={errors.category}>
            {newCategory ? input('category', { placeholder: 'Name of the new category', maxLength: 60, autoFocus: true })
              : <Select {...props('category')} onChange={(e) => { const add = e.target.value === NEW; setNewCategory(add); set('category', add ? '' : e.target.value); }}>
                <option value="">{tr('No category')}</option>{[...new Set([...categories, raw.category])].filter(Boolean).map((c) => <option key={c}>{c}</option>)}<option value={NEW}>{tr('New category…')}</option></Select>}
          </Field>
          <Field label={tr('Unit')} htmlFor="p-unit" error={errors.unit} hint={product?.hasHistory ? tr('Fixed, because this product has stock history') : undefined}>
            <Select {...props('unit')} disabled={product?.hasHistory} onChange={(e) => set('unit', e.target.value)}>{UNITS.map((u) => <option key={u} value={u}>{tr(u)}</option>)}</Select>
          </Field>
        </div>

        {product ? <div className="grid gap-4">
          <Field label={tr('Size')} optional htmlFor="p-size" error={errors.size}>{input('size', { placeholder: tr('e.g. M or 32'), maxLength: 20 })}</Field>
          <Chips label={tr('Colour')} optional dots single add={tr('Other colour')} options={COLOURS} tidy={colourText} value={raw.colour ? [raw.colour] : []} max={30} onChange={(c) => set('colour', c[0] ?? '')} />
        </div> : <VariantFields value={picked} onChange={setPicked} />}

        {!many && <><Field label={tr('Barcode')} optional htmlFor="p-barcode" error={errors.barcode} hint={tr('Scan or type the code on the pack. No code? Generate one.')}>
          <div className="flex flex-wrap gap-2">
            {input('barcode', { inputMode: 'numeric', className: 'tnum min-w-40 flex-1', onKeyDown: (e) => { if (e.key === 'Enter') document.getElementById('p-sku')?.focus(); } })}
            <Button className="h-10" onClick={() => setCamera((c) => !c)} aria-expanded={camera}><Camera size={16} aria-hidden />{camera ? tr('Stop') : tr('Camera')}</Button>
            <Button className="h-10" disabled={!!raw.barcode || busy} onClick={() => run(issueBarcode, (code) => set('barcode', code))}><Barcode size={16} aria-hidden />{tr('Generate')}</Button>
          </div>
        </Field>
        {camera && <CameraScan onCode={(c) => { set('barcode', c); setCamera(false); }} />}
        <BarcodeImage code={raw.barcode.trim()} />
        {isRetailBarcode(raw.barcode.trim()) && <Button className="justify-self-start" disabled={busy} onClick={() => { if (product && !dirty) return onPrint(product); thenPrint.current = true; save(); }}>
          <Tag size={16} aria-hidden />{product && !dirty ? tr('Print labels') : tr('Save and print labels')}</Button>}</>}
        <div className="grid grid-cols-2 items-start gap-4">
          {!many && <Field label={tr('SKU / item code')} optional htmlFor="p-sku" error={errors.sku}>{input('sku')}</Field>}
          <Field label={tr('HSN code')} optional htmlFor="p-hsn" error={errors.hsn}>{input('hsn', { inputMode: 'numeric' })}</Field>
        </div>

        <div className="grid grid-cols-2 items-start gap-4 border-t border-line pt-4">
          <Field label={tr('Purchase price (₹)')} optional={!!product || !(many ? list.some((v) => parseQty(picked.stock[stockKey(v.size, v.colour)] ?? '')) : parseQty(raw.stock))} htmlFor="p-purchase" error={errors.purchase} hint={shop.gstRegistered ? tr('Without GST you can claim back') : tr('The full amount you pay')}>{input('purchase', number)}</Field>
          <Field label={tr('Selling price (₹)')} htmlFor="p-price" error={errors.price} hint={!shop.gstRegistered ? undefined : shop.pricesIncludeGst ? tr('Includes GST') : tr('GST is added on the bill')}>{input('price', number)}</Field>
          <Field label={tr('MRP (₹)')} optional htmlFor="p-mrp" error={errors.mrp} hint={tr('Always includes GST')}>{input('mrp', number)}</Field>
          <Field label={tr('GST rate')} htmlFor="p-gst" error={errors.gst}>
            <Select {...props('gst')} onChange={(e) => set('gst', e.target.value)}>{GST_RATES.map((r) => <option key={r} value={r / 100}>{percent(r)}</option>)}</Select>
          </Field>
        </div>
        <div aria-live="polite" className="grid gap-2" data-testid="margin"><MarginPreview price={price} gst={gst} cost={cost} average={avg4 > 0} shop={shop} />
          {!!mrp && pays !== null && pays > mrp && <Alert tone="warn">{tr(`The customer pays ${rupees(pays)}, which is more than the MRP.`)}</Alert>}</div>

        {many && <div className="grid gap-3 border-t border-line pt-4"><VariantStock value={picked} onChange={setPicked} error={errors.stock} />
          <Button className="justify-self-start" disabled={busy} onClick={() => { thenPrint.current = true; save(); }}><Tag size={16} aria-hidden />{tr('Save and print labels')}</Button></div>}
        <div className="grid grid-cols-2 items-start gap-4 border-t border-line pt-4">
          {!many && <Field label={product ? tr('Stock in hand') : tr('Opening stock')} optional={!product} htmlFor="p-stock" error={errors.stock} hint={product ? tr('Changes only through purchases, sales and stock adjustments') : undefined}>{input('stock', { ...number, disabled: !!product })}</Field>}
          <Field label={tr('Low-stock alert at')} htmlFor="p-low" error={errors.low}>{input('low', number)}</Field>
        </div>
        <label className="flex min-h-10 items-center gap-2.5"><input type="checkbox" className="size-4 accent-brand-500" checked={active} onChange={(e) => { setActive(e.target.checked); setAsk(null); }} />{tr('Active')} <span className="text-sm text-ink-2">{tr('(can be sold and bought)')}</span></label>
      </form>
    </Drawer>
  );
}

function MarginPreview({ price, gst, cost, average, shop }: { price: number | null; gst: number; cost: number | null; average: boolean; shop: ShopSettings }) {
  const tr = useTr();
  if (price === null) return null;
  if (cost === null) return <Alert tone="info">{tr('Add a purchase price to see profit.')}</Alert>;
  const m = margin(price, gst, cost, shop);
  return (
    <div className={`rounded-md px-3 py-2.5 text-sm ${m.profit < 0 ? 'bg-warn-bg text-warn' : 'bg-brand-50 text-brand-700'}`}>
      <p className="font-semibold">{tr(`At today’s price and cost, you ${m.profit < 0 ? 'lose' : 'make'}`)} <span className="tnum">{rupees(Math.abs(m.profit))} ({m.percent})</span></p>
      <p className="tnum">{tr(`${rupees(m.net)} ${shop.gstRegistered ? 'without GST ' : ''}− ${average ? 'average ' : ''}cost ${rupees(cost)}`)}</p>
    </div>
  );
}
