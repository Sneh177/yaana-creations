'use client';
// Date box with our own calendar (D-045). The chosen day travels in a hidden input as YYYY-MM-DD, so plain GET forms work as before.
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import { cn, inputClass } from '@/components/ui';
import { addDays, dayStart, fmtDate, isYmd, monthEnd, monthStart, ymd } from '@/lib/dates';
import { useLang, useTr } from '@/i18n/client';

interface Props { id?: string; name?: string; label?: string; defaultValue?: string; value?: string; onChange?: (day: string) => void; max?: string; required?: boolean; className?: string; 'aria-invalid'?: boolean }
const W = 304, H = 372; // the calendar's size, to keep it on the screen
const addMonths = (day: string, n: number) => {
  const m = Number(day.slice(0, 4)) * 12 + Number(day.slice(5, 7)) - 1 + n, first = `${String(Math.floor(m / 12)).padStart(4, '0')}-${String((m % 12) + 1).padStart(2, '0')}-01`, last = monthEnd(first);
  return `${first.slice(0, 8)}${day.slice(8) > last.slice(8) ? last.slice(8) : day.slice(8)}`;
};

/** A new default from the address (a filter was cleared) starts the box afresh. */
export function DateInput(p: Props) { return <DateBox key={p.defaultValue} {...p} />; }

function DateBox({ id, name, label, defaultValue = '', value, onChange, max, required, className, 'aria-invalid': invalid }: Props) {
  const tr = useTr(), lang = useLang(), popId = useId(), textId = useId();
  const [own, setOwn] = useState(defaultValue), [at, setAt] = useState<string | null>(null), [months, setMonths] = useState(false); // `at`: the day with the cursor; null = closed
  const button = useRef<HTMLButtonElement>(null), pop = useRef<HTMLDivElement>(null), day = value ?? own;
  const text = (d: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(lang === 'gu' ? 'gu-IN-u-nu-latn' : 'en-IN', { timeZone: 'Asia/Kolkata', ...o }).format(dayStart(d));
  const go = (d: string) => setAt(max && d > max ? max : d);
  const choose = (d: string) => { setOwn(d); onChange?.(d); pop.current?.hidePopover(); };
  const focus = () => pop.current?.querySelector<HTMLElement>('[data-at]')?.focus();
  useEffect(() => { if (at) focus(); }, [at, months]);

  function place() {
    const r = button.current!.getBoundingClientRect(), s = pop.current!.style;
    s.left = `${Math.max(8, Math.min(r.left, innerWidth - W - 8))}px`;
    s.top = `${r.bottom + 4 + H <= innerHeight ? r.bottom + 4 : Math.max(8, r.top - H - 4)}px`;
  }
  function onKey(e: KeyboardEvent) {
    if (!at || !(e.target as HTMLElement).hasAttribute('data-at')) return;
    const step = months ? { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -3, ArrowDown: 3, PageUp: -12, PageDown: 12 }[e.key] : { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
    const page = !months && { PageUp: -1, PageDown: 1 }[e.key];
    if (step) { e.preventDefault(); go(months ? addMonths(at, step) : addDays(at, step)); } else if (page) { e.preventDefault(); go(addMonths(at, page)); }
  }

  const today = ymd(), first = at && monthStart(at), sunday = first && addDays(first, -new Date(first).getUTCDay());
  const arrow = 'grid size-9 place-items-center rounded-md text-ink-2 hover:bg-surface-2 hover:text-ink disabled:opacity-30', link = 'h-9 rounded-md px-3 text-sm font-medium text-brand-600 hover:bg-brand-50';
  const move = (n: number) => go(addMonths(at!, months ? n * 12 : n));
  return (
    <>
      {name && <input type="hidden" name={name} value={day} />}
      <button ref={button} type="button" id={id} popoverTarget={popId} aria-label={label} aria-describedby={textId} aria-invalid={invalid} className={cn(inputClass, 'flex items-center md:min-w-38 justify-between gap-2 text-left', className)}>
        <span id={textId} className={cn('tnum truncate', !day && 'text-ink-2')}>{day ? fmtDate(day) : tr('Choose a date')}</span><CalendarDays size={16} className="shrink-0 text-brand-600" aria-hidden />
      </button>
      <div ref={pop} id={popId} popover="auto" role="dialog" aria-label={tr('Choose a date')} onKeyDown={onKey}
        onBeforeToggle={(e) => { if (e.newState === 'open') { place(); setMonths(false); go(isYmd(day) ? day : today); } else setAt(null); }} onToggle={(e) => { if (e.newState === 'open') focus(); }}
        style={{ width: W }} className="fixed inset-auto m-0 rounded-lg border border-line bg-surface p-3 text-ink shadow-pop">
        {at && sunday && <>
          <div className="mb-2 flex items-center justify-between">
            <button type="button" className={arrow} aria-label={months ? tr('Previous year') : tr('Previous month')} onClick={() => move(-1)}><ChevronLeft size={18} aria-hidden /></button>
            <button type="button" className="h-9 rounded-md px-3 font-semibold hover:bg-surface-2" aria-live="polite" onClick={() => setMonths(!months)}>{months ? at.slice(0, 4) : text(at, { month: 'long', year: 'numeric' })}</button>
            <button type="button" className={arrow} aria-label={months ? tr('Next year') : tr('Next month')} disabled={!!max && (months ? at.slice(0, 4) >= max.slice(0, 4) : at.slice(0, 7) >= max.slice(0, 7))} onClick={() => move(1)}><ChevronRight size={18} aria-hidden /></button>
          </div>
          {months ? (
            <div className="grid grid-cols-3 gap-1.5">{Array.from({ length: 12 }, (_, i) => `${at.slice(0, 4)}-${String(i + 1).padStart(2, '0')}`).map((m) => (
              <button key={m} type="button" data-at={at.startsWith(m) || undefined} tabIndex={at.startsWith(m) ? 0 : -1} disabled={!!max && m > max.slice(0, 7)} onClick={() => { go(addMonths(at, Number(m.slice(5)) - Number(at.slice(5, 7)))); setMonths(false); }}
                className={cn('h-14 rounded-md font-medium disabled:opacity-30', day.startsWith(m) ? 'bg-brand-500 text-white' : 'hover:bg-brand-50')}>{text(`${m}-01`, { month: 'short' })}</button>
            ))}</div>
          ) : (
            <div className="grid grid-cols-7 text-center">
              {Array.from({ length: 7 }, (_, i) => <span key={i} className="grid h-8 place-items-center text-xs font-semibold text-ink-2">{text(addDays(sunday, i), { weekday: 'short' })}</span>)}
              {Array.from({ length: 42 }, (_, i) => addDays(sunday, i)).map((d) => (
                <button key={d} type="button" data-at={d === at || undefined} tabIndex={d === at ? 0 : -1} disabled={!!max && d > max} aria-label={fmtDate(d)} aria-pressed={d === day} aria-current={d === today ? 'date' : undefined} onClick={() => choose(d)}
                  className={cn('tnum mx-auto grid size-9 place-items-center rounded-full disabled:opacity-30', d === day ? 'bg-brand-500 font-semibold text-white' : d === today ? 'font-semibold text-brand-700 ring-1 ring-brand-500 ring-inset hover:bg-brand-50' : 'hover:bg-brand-50', d !== day && !d.startsWith(at.slice(0, 7)) && 'text-ink-2 opacity-60')}>{Number(d.slice(8))}</button>
              ))}
            </div>
          )}
          <div className="mt-2 flex justify-between border-t border-line pt-2">
            {required ? <span /> : <button type="button" className={link} onClick={() => choose('')}>{tr('Clear')}</button>}<button type="button" className={link} onClick={() => choose(today)}>{tr('Today')}</button>
          </div>
        </>}
      </div>
    </>
  );
}
