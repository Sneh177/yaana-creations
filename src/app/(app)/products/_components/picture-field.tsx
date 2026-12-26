'use client';
// Choose or take a picture of the product. It is made small here, so a phone photo of 5 MB is saved as a few hundred KB at most.
import { useEffect, useState, type ChangeEvent } from 'react';
import { ImagePlus, Trash2 } from 'lucide-react';
import { Button, buttonClass } from '@/components/ui';
import { Thumb } from '@/components/thumb';
import type { ProductView } from '../_lib/rules';
import { useTr } from '@/i18n/client';

const SIDE = 800;
async function shrink(file: File): Promise<Blob> {
  const pic = await createImageBitmap(file), scale = Math.min(1, SIDE / Math.max(pic.width, pic.height));
  const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(pic.width * scale)); c.height = Math.max(1, Math.round(pic.height * scale));
  const g = c.getContext('2d')!; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(pic, 0, 0, c.width, c.height); pic.close();
  return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('no picture'))), 'image/jpeg', 0.85));
}

export function PictureField({ product, value, onChange }: { product?: ProductView; value: Blob | null | undefined; onChange: (v: Blob | null) => void }) {
  const tr = useTr();
  const [url, setUrl] = useState(''), [problem, setProblem] = useState('');
  useEffect(() => { if (!value) return setUrl(''); const u = URL.createObjectURL(value); setUrl(u); return () => URL.revokeObjectURL(u); }, [value]);
  async function pick(e: ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]; e.target.value = ''; setProblem('');
    if (f) try { onChange(await shrink(f)); } catch { setProblem('This file is not a picture that can be opened. Choose a JPG or PNG.'); }
  }
  const has = value !== null && (!!value || !!product?.image);
  return (
    <div className="flex items-center gap-4">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {url ? <img src={url} alt={tr('The new picture')} className="size-24 rounded-md border border-line object-cover" /> : <Thumb id={product?.id ?? ''} image={value === null ? null : product?.image ?? null} className="size-24" />}
      <div className="grid justify-items-start gap-2">
        <span className="text-sm font-medium">{tr('Product picture')} <span className="font-normal text-ink-2">{tr('(optional)')}</span></span>
        <span className="flex flex-wrap gap-2">
          <label className={buttonClass('secondary', 'md', 'cursor-pointer focus-within:outline-2 focus-within:outline-brand-500')}><ImagePlus size={16} aria-hidden />{has ? tr('Change picture') : tr('Add picture')}<input type="file" accept="image/*" className="sr-only" onChange={pick} /></label>
          {has && <Button variant="ghost" onClick={() => onChange(null)}><Trash2 size={16} aria-hidden />{tr('Remove')}</Button>}
        </span>
        {problem && <p role="alert" className="text-sm text-err">{tr(problem)}</p>}
      </div>
    </div>
  );
}
