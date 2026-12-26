'use client';
// Choose how many labels, see the sheet, print it with the browser's print window (BAR-04, BAR-05).
import { useEffect, useMemo, useRef, useState } from 'react';
import { Printer } from 'lucide-react';
import { Alert, Button, Field, inputClass, Select } from '@/components/ui';
import { Dialog } from '@/components/ui/overlays';
import { labelSheet, LAYOUTS, MAX_LABELS, type LayoutId } from '../_lib/labels';
import { isRetailBarcode, type ProductView, type ShopSettings } from '../_lib/rules';
import { useTr } from '@/i18n/client';

/** `amounts`: how many labels per product id, for example what was just bought. Otherwise one per piece in stock. */
export function LabelsDialog({ products, amounts = {}, shop, start, onClose }: { products: ProductView[]; amounts?: Record<string, number>; shop: ShopSettings; start: string; onClose: () => void }) {
  const tr = useTr();
  const frame = useRef<HTMLIFrameElement>(null);
  const [layout, setLayout] = useState<LayoutId>(start in LAYOUTS ? (start as LayoutId) : 'A4_65');
  const [counts, setCounts] = useState<Record<string, string>>(() => Object.fromEntries(products.map((p) => [p.id, String(amounts[p.id] ?? Math.min(500, Math.max(1, Math.floor(p.stock / 1000))))])));
  const ready = products.filter((p) => isRetailBarcode(p.barcode)), without = products.filter((p) => !isRetailBarcode(p.barcode));
  const wrong = ready.some((p) => !/^\d{1,4}$/.test(counts[p.id] ?? ''));
  const total = wrong ? 0 : ready.reduce((t, p) => t + Number(counts[p.id]), 0);
  const blocked = wrong ? 'Enter whole numbers for the labels.' : total > MAX_LABELS ? `Print up to ${MAX_LABELS} labels at a time.` : '';
  const [screen, setScreen] = useState(0); // the server does not know the width: the preview is drawn in the browser only
  useEffect(() => setScreen(window.innerWidth), []);
  const html = useMemo(() => {
    if (blocked || !total || !screen) return '';
    const l = LAYOUTS[layout], room = Math.min(610, screen - 90);
    return labelSheet(ready.map((product) => ({ product, count: Number(counts[product.id]) })), layout, shop, Math.min(1.5, room / (l.page[0] * 3.78 + 6)));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `ready` comes from `products`
  }, [products, counts, layout, shop, blocked, total, screen]);

  return (
    <Dialog open onClose={onClose} title={tr('Print barcode labels')} size="lg" footer={<>
      <Button onClick={onClose}>{tr('Close')}</Button>
      <Button variant="primary" disabled={!html} onClick={() => frame.current?.contentWindow?.print()}><Printer size={16} aria-hidden />{tr(`Print ${total || ''} ${total === 1 ? 'label' : 'labels'}`)}</Button>
    </>}>
      <div className="grid gap-4">
        <Field label={tr('Label size')} htmlFor="label-size">
          <Select id="label-size" value={layout} onChange={(e) => setLayout(e.target.value as LayoutId)}>{Object.entries(LAYOUTS).map(([id, l]) => <option key={id} value={id}>{tr(l.label)}</option>)}</Select>
        </Field>
        {without.length > 0 && <Alert tone="warn">{tr(`Left out, because ${without.length === 1 ? 'it has' : 'they have'} no barcode yet: ${without.map((p) => p.name).join(', ')}. Edit the product and generate one first.`)}</Alert>}
        {ready.length > 0 && (
          <ul className="max-h-44 divide-y divide-line overflow-y-auto rounded-md border border-line">
            {ready.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-3 px-3 py-1.5">
                <span className="min-w-0 truncate">{p.name}</span>
                <input aria-label={tr(`Labels for ${p.name}`)} inputMode="numeric" className={`${inputClass} tnum max-w-20 text-right`} value={counts[p.id]} aria-invalid={!/^\d{1,4}$/.test(counts[p.id] ?? '')}
                  onChange={(e) => setCounts((c) => ({ ...c, [p.id]: e.target.value }))} />
              </li>
            ))}
          </ul>
        )}
        {blocked && <Alert tone="err">{blocked}</Alert>}
        {html && <div className="grid gap-1.5"><p className="text-sm font-medium">{tr('Preview')}</p>
          <iframe ref={frame} title={tr('Label preview')} srcDoc={html} className="h-72 w-full rounded-md border border-line bg-surface-2" />
          <p className="text-sm text-ink-2">{tr('In the print window choose the same paper size, “Actual size” (100%) and no margins.')}</p></div>}
      </div>
    </Dialog>
  );
}
