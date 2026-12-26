// Reads the filters from the address. Anything unexpected is ignored.
import { z } from 'zod';
import { SHOWS, type Filter } from './rules';

export type Query = Partial<Record<'q' | 'category' | 'show' | 'page', string>>;
export const readFilter = (q: Query): Filter => ({
  text: z.string().max(200).catch('').parse(q.q ?? ''), category: z.uuid().or(z.literal('')).catch('').parse(q.category ?? ''), show: z.enum(SHOWS).catch('active').parse(q.show),
});
/** The same filters for page links. */
export const filterParams = (f: Filter) => ({ q: f.text || undefined, category: f.category || undefined, show: f.show === 'active' ? undefined : f.show });
