'use client';
// Products list: category panel + table (Direction B). Staff can search and print labels; everything else is Admin only.
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Camera, Download, Package, Pencil, Plus, Search, Tag, Upload } from 'lucide-react';
import { Alert, Badge, Button, cn, EmptyState, inputClass, PageHeader, Pager, Panel, Select } from '@/components/ui';
import { Thumb } from '@/components/thumb';
import { Dialog, useToast } from '@/components/ui/overlays';
import { percent, qty, rupees } from '@/lib/money';
import { exportProducts, findBarcode } from '@/server/actions/products';
import type { CategoryView } from '@/server/services/products';
import { filterParams } from '../_lib/filter';
import { baseName, customerPays, unitCost, type Filter, type ProductView, type ShopSettings, type Show } from '../_lib/rules';
import { CameraScan } from './camera-scan';
import { CategoriesDialog, FIRST_CATEGORIES } from './categories-dialog';
import { download, ImportDialog } from './import-dialog';
import { LabelsDialog } from './labels-dialog';
import { StatusBadge } from './parts';
import { ProductDrawer } from './product-drawer';
import { useFilters } from './use-filters';
import { useTr } from '@/i18n/client';

const NO_FILTER: Filter = { text: '', category: '', show: 'active' };
type Labels = { products: ProductView[]; amounts?: Record<string, number> };
type Open = { kind: 'product'; product?: ProductView; barcode?: string } | ({ kind: 'labels' } & Labels) | { kind: 'import' } | { kind: 'camera' } | { kind: 'categories' };
interface Props {
  rows: ProductView[]; total: number; page: number; pageSize: number; filter: Filter; categories: CategoryView[]; counts: { active: number; restock: number };
  shop: ShopSettings & { labelLayout: string }; admin: boolean; labels?: Labels; newBarcode?: string;
}

export function ProductsScreen({ rows, total, page, pageSize, filter, categories, counts, shop, admin, labels, newBarcode }: Props) {
  const tr = useTr();
  const toast = useToast(), router = useRouter();
  const search = useRef<HTMLInputElement>(null);
  const { text, setText, setFilter: change } = useFilters('/products', filter);
  const [picked, setPicked] = useState<ReadonlyMap<string, ProductView>>(new Map());
  const [open, setOpenState] = useState<Open | null>(newBarcode ? { kind: 'product', barcode: newBarcode } : labels ? { kind: 'labels', ...labels } : null);
  const opener = useRef<Element | null>(null);
  const [unknown, setUnknown] = useState('');
  const lookup = useRef(0); // a slow answer must not overwrite what was typed or scanned after it
  const [reprint, setReprint] = useState<ProductView[]>([]); // products whose shelf label shows an old price (B8)

  const setOpen = (o: Open | null) => { if (o) opener.current ??= document.activeElement; setOpenState(o); };
  useEffect(() => { // when a window closes, go back to where the user was, ready for the next scan
    if (open || !opener.current) return;
    const back = opener.current !== document.body && opener.current.isConnected ? (opener.current as HTMLElement) : search.current;
    opener.current = null;
    back?.focus();
    if (back === search.current) search.current?.select();
  }, [open]);

  const setFilter = (f: Partial<Filter>) => { change(f); setUnknown(''); };
  const selected = rows.reduce((m, p) => (m.has(p.id) ? new Map(m).set(p.id, p) : m), picked); // with today's prices
  const allPicked = rows.length > 0 && rows.every((p) => picked.has(p.id));
  const pick = (list: ProductView[], on: boolean) => setPicked((s) => { const n = new Map(s); list.forEach((p) => (on ? n.set(p.id, p) : n.delete(p.id))); return n; });
  const offline = () => toast({ tone: 'err', message: 'No connection. Please try again.' });

  async function scanned(code: string) {
    setOpen(null);
    const n = ++lookup.current, r = await findBarcode(code).catch(() => null);
    if (n !== lookup.current) return;
    if (!r) return offline();
    if (!r.ok) return toast({ tone: 'err', message: r.message });
    const p = r.data;
    setFilter({ ...NO_FILTER, text: p ? p.barcode : code, show: p && !p.active ? 'inactive' : 'active' });
    if (p && admin) setOpen({ kind: 'product', product: p });
    if (!p) setUnknown(code);
  }
  function onSearchKey(e: KeyboardEvent<HTMLInputElement>) {
    const code = e.currentTarget.value.trim();
    if (e.key !== 'Enter' || !/^\d{8,14}$/.test(code)) return;
    e.preventDefault(); // or the same Enter would submit the product form that opens
    e.currentTarget.select(); // the next scan replaces this one
    void scanned(code);
  }
  function saved(list: ProductView[], old: ProductView | undefined, print: boolean) {
    const p = list[0]!, name = list.length > 1 ? baseName(p) : p.name;
    const label = (x: ProductView) => `${customerPays(x.price, x.gst, shop)} ${x.mrp}`;
    if (!print && old?.barcode && p.barcode && label(old) !== label(p)) setReprint((l) => [...l.filter((x) => x.id !== p.id), p]);
    setOpen(print ? { kind: 'labels', products: list } : null);
    if (old) router.refresh(); else setFilter({ ...NO_FILTER, text: name, show: p.active ? 'active' : 'inactive' });
    toast({ tone: 'ok', message: list.length > 1 ? `${name}: ${list.length} products added` : `${name} ${old ? 'updated' : 'added'}` });
  }
  async function exportExcel() {
    const r = await exportProducts(filter).catch(() => null);
    if (!r) return offline();
    if (!r.ok) return toast({ tone: 'err', message: r.message });
    download('products.xlsx', r.data.file);
    toast({ tone: 'ok', message: `${r.data.count} products exported.` });
  }
  const close = () => { setOpen(null); if (labels || newBarcode) router.replace('/products'); }; // a reload must not open the same window again
  const openLabels = () => (selected.size ? setOpen({ kind: 'labels', products: [...selected.values()] }) : toast({ tone: 'info', message: 'Tick the products you want labels for first.' }));

  const th = 'px-3 py-2.5 text-xs font-semibold tracking-wider uppercase text-ink-2';
  const tick = 'grid size-10 cursor-pointer place-items-center';
  const icon = 'grid size-10 place-items-center rounded-md text-ink-2 hover:bg-surface-2 hover:text-ink';

  return (
    <div className="mx-auto max-w-[1280px]">
      <PageHeader title={tr('Products')} subtitle={tr(`${counts.active} products · ${counts.restock} to restock`)} actions={<>
        {admin && <><Button onClick={() => setOpen({ kind: 'import' })}><Upload size={16} aria-hidden />{tr('Import')}</Button>
          <Button onClick={exportExcel}><Download size={16} aria-hidden />{tr('Export')}</Button></>}
        <Button onClick={openLabels}><Tag size={16} aria-hidden />{tr('Labels')}{selected.size > 0 && ` (${selected.size})`}</Button>
        {admin && <Button variant="primary" onClick={() => setOpen({ kind: 'product' })}><Plus size={16} aria-hidden />{tr('Add product')}</Button>}
      </>} />
      {reprint.length > 0 && <div className="mb-4"><Alert tone="warn"><span className="flex flex-wrap items-center gap-x-3 gap-y-2">{tr(`Labels on the shelf for ${reprint.map((p) => p.name).join(', ')} show the old price. Print new labels?`)}<Button size="sm" onClick={() => { setOpen({ kind: 'labels', products: reprint }); setReprint([]); }}>{tr('Print labels')}</Button><Button size="sm" variant="ghost" onClick={() => setReprint([])}>{tr('Not now')}</Button></span></Alert></div>}

      <div className="grid items-start gap-4 lg:grid-cols-[220px_minmax(0,1fr)]">
        <Panel className="hidden p-2 lg:block">
          <div className="flex items-center justify-between pt-1 pb-1.5 pl-2.5"><h2 className="text-xs font-semibold tracking-wider text-ink-2 uppercase">{tr('Categories')}</h2>
            {admin && <Button size="sm" variant="ghost" onClick={() => setOpen({ kind: 'categories' })}>{tr('Edit')}</Button>}</div>
          {[{ id: '', name: tr('All products'), count: counts.active }, ...categories].map((c) => (
            <button key={c.id} aria-pressed={filter.category === c.id} onClick={() => setFilter({ category: c.id })}
              className={cn('flex h-9 w-full items-center justify-between gap-2 rounded-md px-2.5 text-left hover:bg-surface-2', filter.category === c.id && 'bg-brand-50 font-semibold text-brand-700')}>
              <span className="truncate">{c.name}</span><span className="tnum text-ink-2">{c.count}</span>
            </button>
          ))}
        </Panel>

        <Panel>
          <div className="flex flex-wrap gap-2 border-b border-line p-3">
            <div className="relative min-w-52 flex-1">
              <Search size={16} aria-hidden className="pointer-events-none absolute top-3 left-3 text-ink-2" />
              <input ref={search} type="search" aria-label={tr('Search products')} placeholder={tr('Name, SKU, or scan a barcode')} autoComplete="off" className={cn(inputClass, 'pl-9')} value={text} onChange={(e) => { lookup.current++; setText(e.target.value); setUnknown(''); }} onKeyDown={onSearchKey} />
            </div>
            <Button className="h-10" onClick={() => setOpen({ kind: 'camera' })}><Camera size={16} aria-hidden />{tr('Scan')}</Button>
            <Select aria-label={tr('Category')} className="min-w-40 flex-1 lg:hidden" value={filter.category} onChange={(e) => setFilter({ category: e.target.value })}><option value="">{tr('All categories')}</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>
            {admin && <Button className="h-10 lg:hidden" onClick={() => setOpen({ kind: 'categories' })}>{tr('Categories')}</Button>}
            <Select aria-label={tr('Show')} className="min-w-44 flex-1 lg:max-w-48" value={filter.show} onChange={(e) => setFilter({ show: e.target.value as Show })}>
              <option value="active">{tr('Any stock level')}</option><option value="low">{tr('Low stock')}</option><option value="out">{tr('Out of stock')}</option>{admin && <option value="nocost">{tr('No purchase cost')}</option>}<option value="inactive">{tr('Inactive products')}</option>
            </Select>
          </div>
          <div aria-live="polite">{unknown && <div className="p-3 pb-0"><Alert tone="warn"><span className="flex flex-wrap items-center gap-3">{tr(`No product has barcode ${unknown}.`)}{admin && <Button size="sm" onClick={() => setOpen({ kind: 'product', barcode: unknown })}><Plus size={14} aria-hidden />{tr('Add as new product')}</Button>}</span></Alert></div>}</div>

          {rows.length === 0 && !counts.active && filter.show === 'active' && !filter.text && !filter.category ? (
            <EmptyState icon={Package} title={tr('No products yet')} action={admin && <Button variant="primary" onClick={() => setOpen({ kind: 'product' })}><Plus size={16} aria-hidden />{tr('Add product')}</Button>}>{admin ? tr('Add your first product, or import a list from Excel.') : tr('Ask the Admin to add products.')}</EmptyState>
          ) : rows.length === 0 ? (
            <EmptyState icon={Package} title={tr('No products match')} action={<Button onClick={() => setFilter(NO_FILTER)}>{tr('Clear search and filters')}</Button>}>{tr('Try part of the name, the SKU or the barcode.')}</EmptyState>
          ) : (
            <div className="@container relative overflow-x-auto"><table className="w-full">
              <thead className="border-b border-line bg-bg"><tr>
                <th className="w-10 pl-1"><label className={tick}><input type="checkbox" className="size-4 accent-brand-500" aria-label={tr('Select all on this page')} checked={allPicked} onChange={(e) => pick(rows, e.target.checked)} /></label></th>
                <th className={cn(th, 'text-left')}>{tr('Product')}</th><th className={cn(th, 'hidden text-right @min-[900px]:table-cell')}>{tr('Barcode / SKU')}</th>
                {admin && <th className={cn(th, 'hidden text-right md:table-cell')}>{tr('Purchase')}</th>}<th className={cn(th, 'text-right')}>{tr('Selling')}</th><th className={cn(th, 'hidden text-right @min-[900px]:table-cell')}>{tr('GST')}</th>
                <th className={cn(th, 'hidden text-right sm:table-cell')}>{tr('Stock')}</th><th className={cn(th, 'hidden text-left sm:table-cell')}>{tr('Status')}</th><th className="w-12 pr-2"><span className="sr-only">{tr('Actions')}</span></th>
              </tr></thead>
              <tbody className="divide-y divide-line">{rows.map((p) => (
                <tr key={p.id} className={picked.has(p.id) ? 'bg-brand-50' : 'hover:bg-bg'}>
                  <td className="pl-1"><label className={tick}><input type="checkbox" className="size-4 accent-brand-500" aria-label={tr(`Select ${p.name}`)} checked={picked.has(p.id)} onChange={(e) => pick([p], e.target.checked)} /></label></td>
                  <td className="px-3 py-2.5"><div className="flex items-center gap-3"><Thumb {...p} className="size-11" /><div className="min-w-0"><p className="font-semibold">{p.name}</p><p className="text-sm text-ink-2">{p.category || tr('No category')}</p>{p.barcode && <p className="tnum text-sm text-ink-2 hidden @min-[600px]:block @min-[900px]:hidden">{p.barcode}</p>}
                    <p className="tnum mt-1 flex flex-wrap items-center gap-2 text-sm sm:hidden"><StatusBadge product={p} />{qty(p.stock)} {tr(p.unit)}</p></div></div></td>
                  <td className="tnum hidden px-3 text-right @min-[900px]:table-cell">{p.barcode || <span className="text-ink-2">{tr('No barcode')}</span>}<p className="text-sm text-ink-2">{p.sku}</p></td>
                  {admin && <td className="tnum hidden px-3 text-right md:table-cell">{p.cost && unitCost(p.cost) === null ? <Badge tone="warn">{tr('No cost')}</Badge> : p.cost?.purchase ? rupees(p.cost.purchase) : '—'}</td>}
                  <td className="tnum px-3 text-right font-semibold">{rupees(p.price)}{p.mrp !== null && <p className="text-sm font-normal text-ink-2 sm:whitespace-nowrap">{tr(`MRP ${rupees(p.mrp)}`)}</p>}</td>
                  <td className="tnum hidden px-3 text-right @min-[900px]:table-cell">{percent(p.gst)}</td>
                  <td className="tnum hidden px-3 text-right whitespace-nowrap sm:table-cell">{qty(p.stock)} <span className="text-sm text-ink-2">{tr(p.unit)}</span></td>
                  <td className="hidden px-3 whitespace-nowrap sm:table-cell"><StatusBadge product={p} /></td>
                  <td className="pr-2"><div className="flex flex-col justify-end sm:flex-row">
                    {admin && <button className={icon} aria-label={tr(`Edit ${p.name}`)} title={tr('Edit')} onClick={() => setOpen({ kind: 'product', product: p })}><Pencil size={16} aria-hidden /></button>}
                    <button className={icon} aria-label={tr(`Print labels for ${p.name}`)} title={tr('Print labels')} onClick={() => setOpen({ kind: 'labels', products: [p] })}><Tag size={16} aria-hidden /></button>
                  </div></td>
                </tr>
              ))}</tbody>
            </table></div>
          )}
          {rows.length > 0 && shop.gstRegistered && <p className="border-t border-line px-4 py-2 text-sm text-ink-2">{tr(`Selling prices ${shop.pricesIncludeGst ? 'include' : 'don’t include'} GST`)}</p>}
          <Pager page={page} pageSize={pageSize} total={total} path="/products" params={filterParams(filter)} />
        </Panel>
      </div>

      {open?.kind === 'product' && <ProductDrawer product={open.product} barcode={open.barcode} categories={categories.length ? categories.map((c) => c.name) : FIRST_CATEGORIES} shop={shop} onSave={(list, print) => saved(list, open.product, print)} onPrint={(p) => setOpen({ kind: 'labels', products: [p] })} onClose={close} />}
      {open?.kind === 'labels' && <LabelsDialog products={open.products} amounts={open.amounts} start={shop.labelLayout} shop={shop} onClose={close} />}
      {open?.kind === 'categories' && <CategoriesDialog categories={categories} onClose={() => setOpen(null)} />}
      {open?.kind === 'import' && <ImportDialog onClose={() => setOpen(null)} onImported={(n) => { setFilter(NO_FILTER); router.refresh(); setOpen(null); toast({ tone: 'ok', message: `${n} ${n === 1 ? 'product' : 'products'} added` }); }} />}
      {open?.kind === 'camera' && <Dialog open onClose={() => setOpen(null)} title={tr('Scan a barcode')}><CameraScan onCode={scanned} /></Dialog>}
    </div>
  );
}
