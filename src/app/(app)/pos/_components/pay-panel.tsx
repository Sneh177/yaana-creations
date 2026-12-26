'use client';
// Right side of the billing screen: summary and how the customer pays. The payable amount and Finish live in PosScreen, always in view.
import type { KeyboardEvent } from 'react';
import { Banknote, QrCode, type LucideIcon } from 'lucide-react';
import { cn, Field, Input, Kbd } from '@/components/ui';
import type { Bill } from '@/lib/gst';
import { plainPaise, rupees } from '@/lib/money';
import { quickCash, type Pay, type PayMode, type Settled } from './cart';
import { useTr } from '@/i18n/client';

const BUTTONS: [PayMode, string, LucideIcon][] = [['CASH', 'Cash', Banknote], ['UPI', 'UPI', QrCode]];
export const KEY_MODES = BUTTONS.map(([m]) => m);

const Row = ({ label, value }: { label: string; value: string }) => <div className="flex justify-between gap-3"><dt className="text-ink-2">{label}</dt><dd className="tnum">{value}</dd></div>;

export function PayPanel({ bill, isGst, pay, settled, setPay, onFinish }: { bill: Bill; isGst: boolean; pay: Pay; settled: Settled; setPay: (p: Pay) => void; onFinish: () => void }) {
  const tr = useTr();
  const enter = { onKeyDown: (e: KeyboardEvent) => { if (e.key === 'Enter' && !e.ctrlKey) { e.preventDefault(); onFinish(); } } }, total = bill.grandTotal;
  return (
    <div className="grid content-start gap-4 px-4 py-4 lg:px-5">
      <dl className="grid gap-1">
        <Row label={isGst ? tr('Value before GST') : tr('Items')} value={rupees(bill.subTotal)} />
        {bill.discountTotal > 0 && <Row label={tr('Discount')} value={rupees(-bill.discountTotal)} />}
        {bill.cgst + bill.sgst > 0 && <><Row label={tr('CGST')} value={rupees(bill.cgst)} /><Row label={tr('SGST')} value={rupees(bill.sgst)} /></>}
        {bill.igst > 0 && <Row label={tr('IGST (other state)')} value={rupees(bill.igst)} />}
        {bill.roundOff !== 0 && <Row label={tr('Round off')} value={rupees(bill.roundOff)} />}
      </dl>
      <div role="group" aria-label={tr('How the customer pays')} className="grid grid-cols-2 gap-2">
        {BUTTONS.map(([m, name, Icon], i) => (
          <button key={m} type="button" aria-pressed={pay.mode === m} onClick={() => setPay({ ...pay, mode: m })}
            className={cn('relative grid h-14 place-items-center content-center gap-0.5 rounded-md border text-sm font-medium', pay.mode === m ? 'border-brand-500 bg-brand-50 text-brand-700 ring-1 ring-brand-500' : 'border-line-strong bg-surface hover:bg-surface-2')}>
            <Icon size={18} aria-hidden />{tr(name)}<span aria-hidden className="absolute top-1 right-1 hidden lg:block"><Kbd>{i + 1}</Kbd></span>
          </button>
        ))}
      </div>
      {pay.mode === 'CASH' && total > 0 && (
        <Field label={tr('Cash received (₹)')} htmlFor="pay-cash" error={settled.problem ?? undefined}>
          <Input id="pay-cash" inputMode="decimal" autoComplete="off" className="tnum text-right font-semibold" placeholder={plainPaise(total)} value={pay.received} aria-invalid={!!settled.problem} onChange={(e) => setPay({ ...pay, received: e.target.value })} {...enter} />
          <div className="flex gap-2">{quickCash(total).map((n) => <button key={n} type="button" onClick={() => setPay({ ...pay, received: plainPaise(n) })} className="tnum h-10 flex-1 rounded-md border border-line bg-surface text-sm font-medium hover:bg-surface-2 md:h-8">{rupees(n).replace(/\.00$/, '')}</button>)}</div>
        </Field>
      )}
      {pay.mode === 'UPI' && (
        <Field label={tr('Reference')} optional htmlFor="pay-ref" hint={tr('Finish shows the QR code for the exact amount')}><Input id="pay-ref" autoComplete="off" maxLength={60} value={pay.reference} onChange={(e) => setPay({ ...pay, reference: e.target.value })} {...enter} /></Field>
      )}
      <div aria-live="polite" className="empty:hidden">
        {total > 0 && (settled.problem ? pay.mode !== 'CASH' && <p className="text-sm text-err">{tr(settled.problem)}</p>
          : settled.change > 0 ? <p className="flex justify-between rounded-md bg-ok-bg px-3 py-2 font-semibold text-ok"><span>{tr('Give back')}</span><span className="tnum">{rupees(settled.change)}</span></p>
            : settled.due > 0 && <p className="flex justify-between rounded-md bg-warn-bg px-3 py-2 font-semibold text-warn"><span>{tr('Customer owes')}</span><span className="tnum">{rupees(settled.due)}</span></p>)}
      </div>
    </div>
  );
}
