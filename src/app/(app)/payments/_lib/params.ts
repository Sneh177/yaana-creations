// Filters come from the address, so anything may be in them: only usable values pass.
import { z } from 'zod';
import { isYmd } from '@/lib/dates';

export type SearchParams = Promise<Record<string, string | string[] | undefined>>;
export async function readParams(searchParams: SearchParams) {
  const all = await searchParams;
  const text = (k: string) => { const v = all[k]; return (Array.isArray(v) ? v[0] : v)?.trim().slice(0, 100) || undefined; };
  return {
    text,
    id: (k: string) => z.uuid().safeParse(text(k)).data,
    day: (k: string) => { const v = text(k); return v && isYmd(v) ? v : undefined; },
    oneOf: <T extends string>(k: string, values: readonly T[]) => values.find((v) => v === text(k)),
    page: Math.min(100_000, Math.max(1, Math.floor(Number(text('page'))) || 1)),
  };
}
