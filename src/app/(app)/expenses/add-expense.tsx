'use client';
import { DateInput } from '@/components/date-input';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button, Field, Input, Select } from '@/components/ui';
import { useToast } from '@/components/ui/overlays';
import { saveExpense } from '@/server/actions/expenses';
import { ActionDialog } from '../payments/_components/action-dialog';
import { CASH, HowFields, type Bank, type How } from '../payments/_components/how-fields';
import { useTr } from '@/i18n/client';

const NEW = '+new';
interface Props { categories: string[]; banks: Bank[]; today: string; gstShop: boolean }
export function AddExpense(p: Props) {
  const tr = useTr();
  const [open, setOpen] = useState(false);
  return <><Button variant="primary" onClick={() => setOpen(true)}>{tr('Add expense')}</Button>{open && <ExpenseDialog {...p} onClose={() => setOpen(false)} />}</>;
}

function ExpenseDialog({ categories, banks, today, gstShop, onClose }: Props & { onClose: () => void }) {
  const tr = useTr();
  const [clientRequestId] = useState(() => crypto.randomUUID()), [how, setHow] = useState<How>(CASH), [category, setCategory] = useState(''), router = useRouter(), toast = useToast();
  const [v, setV] = useState({ date: today, amount: '', gst: '', gstin: '', note: '', other: '' });
  const box = (k: keyof typeof v) => ({ id: `e-${k}`, value: v[k], onChange: (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value }) });
  return (
    <ActionDialog title={tr('Add expense')} submitLabel={tr('Save expense')} size="lg" onClose={onClose} onDone={() => { onClose(); toast({ tone: 'ok', message: 'Expense saved.' }); router.refresh(); }}
      run={() => saveExpense({ clientRequestId, date: v.date, category: category === NEW ? v.other : category, amount: v.amount, gst: v.gst, gstin: v.gstin, note: v.note, mode: how.mode, accountId: how.accountId })}>
      {(e) => (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={tr('Category')} htmlFor="e-category" error={category === NEW ? undefined : e.category}><Select id="e-category" value={category} onChange={(x) => setCategory(x.target.value)} aria-invalid={!!e.category}><option value="">{tr('Choose…')}</option>{categories.map((c) => <option key={c} value={c}>{tr(c)}</option>)}<option value={NEW}>{tr('New category…')}</option></Select></Field>
          {category === NEW && <Field label={tr('New category')} htmlFor="e-other" error={e.category}><Input {...box('other')} maxLength={40} autoFocus /></Field>}
          <Field label={tr('Amount paid (₹)')} htmlFor="e-amount" error={e.amount}><Input {...box('amount')} inputMode="decimal" aria-invalid={!!e.amount} /></Field>
          <Field label={tr('Date')} htmlFor="e-date" error={e.date}><DateInput id="e-date" value={v.date} onChange={(date) => setV({ ...v, date })} max={today} required aria-invalid={!!e.date} /></Field>
          <HowFields value={how} onChange={setHow} banks={banks} noReference />
          {gstShop && <>
            <Field label={tr('GST in this amount (₹)')} optional htmlFor="e-gst" error={e.gst}><Input {...box('gst')} inputMode="decimal" aria-invalid={!!e.gst} /></Field>
            <Field label={tr('Supplier GSTIN')} optional htmlFor="e-gstin" error={e.gstin} hint={tr('Needed to claim the GST')}><Input {...box('gstin')} maxLength={15} className="uppercase" aria-invalid={!!e.gstin} /></Field>
          </>}
          <div className="sm:col-span-2"><Field label={tr('Note')} optional htmlFor="e-note" error={e.note}><Input {...box('note')} maxLength={200} /></Field></div>
        </div>
      )}
    </ActionDialog>
  );
}
