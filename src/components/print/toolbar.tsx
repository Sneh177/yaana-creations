'use client';
// Buttons above a printed page. They are never printed. `auto`: opens the print window once, then forgets it, so a reload does not print again.
import Link from 'next/link';
import { useCallback, useEffect } from 'react';
import { Download, Printer } from 'lucide-react';
import { Button, buttonClass } from '@/components/ui';
import { FORMATS, PAPER, type Format } from './styles';

/** A roll has no fixed length: give the page exactly the height of the receipt. */
function fitRoll(format: Format) {
  if (format === 'A4') return;
  const id = 'pd-page', height = Math.ceil((document.querySelector('.pd')!.getBoundingClientRect().height * 25.4) / 96) + 2;
  const style = document.getElementById(id) ?? document.head.appendChild(Object.assign(document.createElement('style'), { id }));
  style.textContent = `@page{size:${PAPER[format].page}mm ${Math.max(height, PAPER[format].page + 1)}mm;margin:0}`;
}

export function PrintToolbar({ format, path, extra = '', auto, pdf }: { format: Format; path: string; extra?: string; auto: boolean; pdf?: string }) {
  const print = useCallback(async () => {
    await document.fonts.ready;
    await Promise.all([...document.images].map((i) => i.decode().catch(() => {})));
    fitRoll(format);
    window.print();
  }, [format]);
  useEffect(() => {
    document.getElementById('pd-page')?.remove(); // left over from another paper size
    if (!auto) return;
    const t = setTimeout(() => { window.history.replaceState(null, '', `${path}?format=${format}${extra}`); void print(); }, 50);
    return () => clearTimeout(t);
  }, [auto, extra, format, path, print]);
  return (
    <div className="mx-auto mb-4 flex max-w-[210mm] flex-wrap items-center justify-between gap-2 print:hidden">
      <nav aria-label="Paper size" className="flex gap-1">
        {(Object.keys(FORMATS) as Format[]).map((f) => <Link key={f} replace href={`${path}?format=${f}${extra}`} aria-current={f === format ? 'page' : undefined} className={buttonClass(f === format ? 'primary' : 'secondary', 'md')}>{FORMATS[f]}</Link>)}
      </nav>
      <span className="flex gap-2">
        {pdf && <a className={buttonClass()} href={pdf} download><Download size={16} aria-hidden />PDF</a>}
        <Button variant="primary" onClick={print}><Printer size={16} aria-hidden />Print</Button>
      </span>
    </div>
  );
}
