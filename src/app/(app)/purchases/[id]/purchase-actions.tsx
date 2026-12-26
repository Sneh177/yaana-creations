'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button, Input } from '@/components/ui';
import { useToast } from '@/components/ui/overlays';
import { calcReturnLine } from '@/lib/gst';
import { parseQty, plainQty, qty as showQty, rupees } from '@/lib/money';
import { cancelPurchase, returnPurchase } from '@/server/actions/purchases';
import type { PurchaseDetail } from '@/server/services/purchases';
import { ActionDialog, ReasonField } from '../../payments/_components/action-dialog';
import { RefundChoice, type Bank, type How } from '../../payments/_components/how-fields';
import { useTr } from '@/i18n/client';

interface Props { purchase: PurchaseDetail; banks: Bank[] }
export function PurchaseActions(p: Props) {
  const tr = useTr();
  const [open, setOpen] = useState<'return' | 'cancel' | null>(null), close = () => setOpen(null), any = p.purchase.lines.some((l) => l.returnedQty < l.qty);
  return (
    <>
      {any && <Button onClick={() => setOpen('return')}>{tr('Return to supplier')}</Button>}
      {p.purchase.returns.length === 0 && <Button onClick={() => setOpen('cancel')}>{tr('Cancel purchase')}</Button>}
      {open === 'return' && <ReturnDialog {...p} onClose={close} />}
      {open === 'cancel' && <CancelDialog {...p} onClose={close} />}
    </>
  );
}

function CancelDialog({ purchase: p, banks, onClose }: Props & { onClose: () => void }) {
  const tr = useTr();
  const [reason, setReason] = useState(''), [refund, setRefund] = useState<How | null>(null), router = useRouter(), toast = useToast();
  return (
    <ActionDialog title={tr(`Cancel ${p.number}`)} submitLabel={tr('Cancel purchase')} danger size="lg" onClose={onClose} run={(confirmNegative) => cancelPurchase({ id: p.id, reason, refund, confirmNegative })}
      onDone={() => { onClose(); toast({ tone: 'ok', message: `${p.number} is cancelled.` }); router.refresh(); }}>
      {(e) => <>
        <p className="text-ink-2">{tr(`The goods leave your stock and the bill of ${rupees(p.total)} from ${p.supplier.name} no longer counts. This cannot be undone.`)}</p>
        <ReasonField value={reason} onChange={setReason} error={e.reason} placeholder={tr('For example: entered twice')} />
        {p.paid > 0 && <RefundChoice value={refund} onChange={setRefund} banks={banks} amount={rupees(p.paid)} />}
      </>}
    </ActionDialog>
  );
}

function ReturnDialog({ purchase: p, banks, onClose }: Props & { onClose: () => void }) {
  const tr = useTr();
  const [clientRequestId] = useState(() => crypto.randomUUID()), [reason, setReason] = useState(''), [refund, setRefund] = useState<How | null>(null), [typed, setTyped] = useState<Record<string, string>>({}), router = useRouter(), toast = useToast();
  const chosen = p.lines.map((l) => ({ l, n: parseQty(typed[l.id] ?? '') ?? 0 })), valid = chosen.every(({ l, n }) => n <= l.qty - l.returnedQty);
  // Preview only, same rule as the service: the last return credits exactly what is left of the bill.
  const value = !valid ? 0 : chosen.reduce((a, { l, n }) => a + calcReturnLine(l, n).lineTotal, 0), rest = p.total - p.returned;
  const total = valid && chosen.every(({ l, n }) => l.returnedQty + n === l.qty) ? rest : Math.min(value, rest), overpaid = Math.max(0, p.paid + p.returned + total - p.total);
  return (
    <ActionDialog title={tr('Return to supplier')} submitLabel={tr('Save return')} size="lg" onClose={onClose}
      run={(confirmNegative) => returnPurchase({ clientRequestId, purchaseId: p.id, reason, refund: overpaid ? refund : null, confirmNegative, lines: Object.entries(typed).filter(([, t]) => t.trim()).map(([lineId, qty]) => ({ lineId, qty })) })}
      onDone={(r) => { onClose(); toast({ tone: 'ok', message: `Debit note ${r.number} saved.`, action: { label: 'Print', onClick: () => window.open(`/print/debit-note/${r.id}?auto=1`, '_blank') } }); router.refresh(); }}>
      {(e) => <>
        <ul className="divide-y divide-line rounded-md border border-line">
          {p.lines.filter((l) => l.returnedQty < l.qty).map((l) => {
            const max = l.qty - l.returnedQty, bad = (parseQty(typed[l.id]?.trim() || '0') ?? Infinity) > max;
            return (
              <li key={l.id} className="flex items-center justify-between gap-3 px-3 py-2">
                <label htmlFor={`r-${l.id}`} className="min-w-0"><span className="block font-medium">{l.name}</span><span className={bad ? 'text-xs text-err' : 'text-xs text-ink-2'}>{tr(`Up to ${showQty(max)} ${l.unit}`)}</span></label>
                <span className="flex items-center gap-2"><Input id={`r-${l.id}`} inputMode="decimal" className="w-20 text-right" placeholder="0" value={typed[l.id] ?? ''} aria-invalid={bad} onChange={(x) => setTyped({ ...typed, [l.id]: x.target.value })} /><Button size="sm" aria-label={tr(`Return all of ${l.name}`)} onClick={() => setTyped({ ...typed, [l.id]: plainQty(max) })}>{tr('All')}</Button></span>
              </li>
            );
          })}
        </ul>
        <p className="flex justify-between font-semibold"><span>{tr('Return amount, with GST')}</span><span className="tnum">{rupees(total)}</span></p>
        <ReasonField value={reason} onChange={setReason} error={e.reason} placeholder={tr('For example: torn, wrong size')} />
        {overpaid > 0 ? <RefundChoice value={refund} onChange={setRefund} banks={banks} amount={rupees(overpaid)} /> : <p className="text-sm text-ink-2">{tr(`What you owe ${p.supplier.name} goes down by this amount.`)}</p>}
      </>}
    </ActionDialog>
  );
}
