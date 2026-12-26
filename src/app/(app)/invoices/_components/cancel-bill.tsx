'use client';
import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Ban } from 'lucide-react';
import { Alert, Button, Field, Input } from '@/components/ui';
import { Dialog, useToast } from '@/components/ui/overlays';
import { rupees } from '@/lib/money';
import { cancelBill } from '@/server/actions/billing';
import { RefundField, type Refund } from './refund-field';
import { useTr } from '@/i18n/client';

export function CancelBill({ id, number, paid, hasCustomer }: { id: string; number: string; paid: number; hasCustomer: boolean }) {
  const tr = useTr();
  const router = useRouter(), toast = useToast(), [open, setOpen] = useState(false), [busy, setBusy] = useState(false), [problem, setProblem] = useState(''), [reason, setReason] = useState(''), [refund, setRefund] = useState<Refund>('CASH');
  async function send(e: FormEvent) {
    e.preventDefault(); if (busy) return;
    setBusy(true); setProblem('');
    try {
      const r = await cancelBill({ id, reason, refund });
      if (!r.ok) return setProblem(r.message);
      setOpen(false); toast({ tone: 'ok', message: r.data.refunded ? `${number} is cancelled. Give back ${rupees(r.data.refunded)}.` : `${number} is cancelled.` }); router.refresh();
    } catch { setProblem('No answer from the server. Reload the page to see if the bill is cancelled.'); } finally { setBusy(false); }
  }
  return (
    <>
      <Button onClick={() => setOpen(true)}><Ban size={16} aria-hidden />{tr('Cancel bill')}</Button>
      {open && (
        <Dialog open onClose={() => setOpen(false)} title={tr(`Cancel ${number}?`)}>
          <form onSubmit={send} className="grid gap-4">
            <p className="text-ink-2">{tr('The items go back to stock and the bill no longer counts as a sale. It keeps its number. This cannot be undone.')}</p>
            {problem && <Alert tone="err">{problem}</Alert>}
            <Field label={tr('Reason')} htmlFor="reason"><Input id="reason" value={reason} onChange={(e) => setReason(e.target.value)} minLength={3} maxLength={200} required autoComplete="off" /></Field>
            {paid > 0 && <><p className="font-medium">{tr(`The customer paid ${rupees(paid)}.`)}</p><RefundField value={refund} set={setRefund} hasCustomer={hasCustomer} /></>}
            <div className="flex justify-end gap-2"><Button onClick={() => setOpen(false)}>{tr('Keep the bill')}</Button><Button type="submit" variant="danger" disabled={busy}>{busy ? tr('Cancelling…') : tr('Cancel the bill')}</Button></div>
          </form>
        </Dialog>
      )}
    </>
  );
}
