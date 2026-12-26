// Product picture, or a shirt when there is none. The product name always stands next to it, so the picture itself is silent.
import { Shirt } from 'lucide-react';
import { cn } from '@/components/ui';

export const imageUrl = (id: string, image: number) => `/products/${id}/image?v=${image}`;
export function Thumb({ id, image, className }: { id: string; image: number | null; className?: string }) {
  const box = cn('shrink-0 rounded-md border border-line bg-surface-2', className);
  if (!image) return <span aria-hidden className={cn('grid place-items-center text-ink-3', box)}><Shirt className="size-1/2 max-h-12" strokeWidth={1.25} /></span>;
  // eslint-disable-next-line @next/next/no-img-element -- private, already small, and served with its own cache rule
  return <img src={imageUrl(id, image)} alt="" loading="lazy" className={cn('object-cover', box)} />;
}
