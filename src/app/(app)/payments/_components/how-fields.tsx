'use client';
// Cash, UPI, card or bank; which bank account; reference number.
import { Field, Input, Select } from '@/components/ui';
import { MODES } from './how-modes';
import { useTr } from '@/i18n/client';

export interface How { mode: keyof typeof MODES; accountId: string | null; reference: string }
export const CASH: How = { mode: 'CASH', accountId: null, reference: '' };
export interface Bank { id: string; name: string }

export function HowFields({ value, onChange, banks, noReference }: { value: How; onChange: (h: How) => void; banks: Bank[]; noReference?: boolean }) {
  const tr = useTr();
  const set = (x: Partial<How>) => onChange({ ...value, ...x });
  return (
    <>
      <Field label={tr('How')} htmlFor="mode"><Select id="mode" value={value.mode} onChange={(e) => set({ mode: e.target.value as How['mode'] })}>{Object.entries(MODES).map(([k, v]) => <option key={k} value={k}>{tr(v)}</option>)}</Select></Field>
      {value.mode !== 'CASH' && banks.length > 1 && <Field label={tr('Bank account')} htmlFor="account"><Select id="account" value={value.accountId ?? banks[0]!.id} onChange={(e) => set({ accountId: e.target.value })}>{banks.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</Select></Field>}
      {value.mode !== 'CASH' && !noReference && <Field label={tr('Reference number')} optional htmlFor="reference"><Input id="reference" value={value.reference} maxLength={60} onChange={(e) => set({ reference: e.target.value })} /></Field>}
    </>
  );
}

/** For money that comes back: received now, or kept as credit with the supplier. */
export function RefundChoice({ value, onChange, banks, amount }: { value: How | null; onChange: (h: How | null) => void; banks: Bank[]; amount: string }) {
  const tr = useTr();
  return (
    <fieldset className="grid gap-3">
      <legend className="mb-1.5 text-sm font-medium">{tr(`${amount} was paid for these goods. What happens with it?`)}</legend>
      <label className="flex min-h-10 items-center gap-2 md:min-h-0"><input type="radio" name="refund" checked={!value} onChange={() => onChange(null)} className="size-4 accent-brand-500" /> {tr('Keep it as credit with the supplier')}</label>
      <label className="flex min-h-10 items-center gap-2 md:min-h-0"><input type="radio" name="refund" checked={!!value} onChange={() => onChange(CASH)} className="size-4 accent-brand-500" /> {tr('The supplier gave it back today')}</label>
      {value && <div className="grid gap-3 sm:grid-cols-2"><HowFields value={value} onChange={onChange} banks={banks} /></div>}
    </fieldset>
  );
}
