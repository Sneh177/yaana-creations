// Period choice as plain links and a GET form: works without JavaScript, and the address can be shared. Also used by the dashboard.
import { DateInput } from '@/components/date-input';
import Link from 'next/link';
import { Button, cn } from '@/components/ui';
import { PRESETS, type Preset, type Range } from '@/server/services/reports';
import { getTr } from '@/i18n/server';

export const segment = (active: boolean) => cn('grid h-10 place-items-center rounded-md border px-3 text-sm font-medium whitespace-nowrap md:h-9', active ? 'border-brand-500 bg-brand-50 text-brand-700' : 'border-line-strong bg-surface text-ink hover:bg-surface-2');

export async function RangeBar({ path, range, presets }: { path: string; range: Range & { preset?: Preset }; presets: (keyof typeof PRESETS)[] }) {
  const tr = await getTr();
  return (
    <div className="mb-4 flex flex-wrap items-center gap-2 print:hidden">
      <nav aria-label={tr('Period')} className="flex flex-wrap gap-2">
        {presets.map((p) => <Link key={p} href={`${path}?range=${p}`} aria-current={range.preset === p ? 'true' : undefined} className={segment(range.preset === p)}>{tr(PRESETS[p])}</Link>)}
      </nav>
      <form action={path} className="flex w-full items-center gap-2 md:w-auto" key={`${range.from}${range.to}`}>
        <input type="hidden" name="range" value="custom" />
        <DateInput name="from" label={tr('From date')} defaultValue={range.from} required className="flex-1 md:h-9 md:w-38 md:flex-none" />
        <span className="hidden text-sm text-ink-2 md:inline">{tr('to')}</span>
        <DateInput name="to" label={tr('To date')} defaultValue={range.to} required className="flex-1 md:h-9 md:w-38 md:flex-none" />
        <Button type="submit">{tr('Show')}</Button>
      </form>
    </div>
  );
}
