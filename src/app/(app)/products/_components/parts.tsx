'use client';
// Small pieces shared by the product and stock screens.
import { Badge } from '@/components/ui';
import { barcodeModules, barcodePath, stockStatus, type ProductView } from '../_lib/rules';
import { useTr } from '@/i18n/client';

export function StatusBadge({ product: p }: { product: ProductView }) {
  const tr = useTr();
  if (!p.active) return <Badge>{tr('Inactive')}</Badge>;
  const s = stockStatus(p);
  return s === 'out' ? <Badge tone="err">{tr('Out of stock')}</Badge> : s === 'low' ? <Badge tone="warn">{tr('Low stock')}</Badge> : <Badge tone="ok">{tr('In stock')}</Badge>;
}

export function BarcodeImage({ code }: { code: string }) {
  const tr = useTr();
  const modules = barcodeModules(code);
  if (!modules) return null;
  return (
    <figure className="grid w-fit justify-items-center rounded-md border border-line bg-white px-2 pt-2 pb-1">
      <svg viewBox={`0 0 ${modules.length + 18} 40`} width={(modules.length + 18) * 1.5} height={60} shapeRendering="crispEdges" role="img" aria-label={tr(`Barcode ${code}`)}><path d={barcodePath(modules, 40)} /></svg>
      <figcaption className="tnum text-xs tracking-widest">{code}</figcaption>
    </figure>
  );
}

export { Drawer } from '@/components/ui/overlays';
