// A small circle in the colour itself, beside its name. A name we cannot draw gets a rainbow circle.
import { cn } from '@/components/ui';
import { colourCode } from '@/app/(app)/products/_lib/rules';

export const ColourDot = ({ name, className }: { name: string; className?: string }) => (
  <span aria-hidden className={cn('inline-block size-5 shrink-0 rounded-full border border-ink/25', className)} style={{ background: colourCode(name) ?? 'conic-gradient(#d12f2f, #f5c518, #2e8b45, #2563c9, #7a3fa0, #d12f2f)' }} />
);
