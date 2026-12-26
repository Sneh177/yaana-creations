'use client';
// Choose what comes back. The amounts shown use the same rule as the server, which works them out again.
import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { CircleCheck, Printer } from 'lucide-react';
import { Alert, Button, ButtonLink, buttonClass, EmptyState, Field, Input, Panel } from '@/components/ui';
import { calcReturnLine } from '@/lib/gst';
import { parseQty, plainQty, qty as showQty, rupees } from '@/lib/money';
import { saveReturn } from '@/server/actions/returns';
import type { SavedReturn } from '@/server/services/returns';
import { RefundField, type Refund } from '../../_components/refund-field';
import { useTr } from '@/i18n/client';

interface BillLine { id: string; name: string; unit: string; qty: number; returnedQty: number; taxable: number; cgst: number; sgst: number; igst: number }
export function ReturnForm({ bill }: { bill: { id: string; total: number; returned: number; paid: number; hasCustomer: boolean; lines: BillLine[] } }) {
  const tr = useTr();
  const [requestId, setRequestId] = useState(''), [typed, setTyped] = useState<Record<string, string>>({}), [reason, setReason] = useState(''), [refund, setRefund] = useState<Refund>('CASH');
  const [busy, setBusy] = useState(false), [lost, setLost] = useState(false), [problem, setProblem] = useState(''), [done, setDone] = useState<SavedReturn | null>(null);

  const rows = bill.lines.map((l) => {
    const text = typed[l.id]?.trim() ?? '', left = l.qty - l.returnedQty, n = text ? parseQty(text) : 0;
    return { l, text, left, n: n ?? 0, error: n === null ? 'Enter a number' : n > left ? `Only ${showQty(left)} ${l.unit} left` : undefined };
  });
  const chosen = rows.filter((r) => r.n > 0), bad = rows.some((r) => r.error), left = bill.total - bill.returned;
  const value = bad ? 0 : chosen.reduce((a, r) => a + calcReturnLine({ ...r.l, costTotal: 0 }, r.n).lineTotal, 0);
  const total = !bad && rows.every((r) => r.n === r.left) ? left : Math.min(value, left), back = Math.max(0, bill.paid + total - left);

  async function send(e: FormEvent) {
    e.preventDefault(); if (busy || bad) return;
    if (!chosen.length) return setProblem('Choose what is coming back.');
    const id = requestId || crypto.randomUUID(); // the same id on every try, so a return is never saved twice
    setRequestId(id); setBusy(true); setProblem('');
    try {
      const r = await saveReturn({ clientRequestId: id, invoiceId: bill.id, reason, refund, lines: chosen.map((x) => ({ invoiceLineId: x.l.id, qty: plainQty(x.n) })) });
      setLost(false);
      if (r.ok) setDone(r.data); else setProblem(`Nothing was saved. ${r.message}`);
    } catch { setLost(true); setProblem('No answer from the server. Press “Save return” again: it can never be saved twice.'); } finally { setBusy(false); }
  }

  if (done) return (
    <Panel><EmptyState icon={CircleCheck} title={tr(`Return saved: ${done.number}`)} action={<div className="flex flex-wrap justify-center gap-2 pt-2">
      <a className={buttonClass('primary')} href={`/print/credit-note/${done.id}?auto=1`} target="_blank" rel="noopener"><Printer size={16} aria-hidden />{tr('Print credit note')}</a><ButtonLink href={`/invoices/${bill.id}`}>{tr('See the bill')}</ButtonLink></div>}>
      {done.refunded > 0 ? <>{tr('Give back')} <b className="tnum text-ink">{rupees(done.refunded)}</b>{tr('. The items are in stock again.')}</> : <>{tr(`${rupees(done.total)} was credited to the customer. The items are in stock again.`)}</>}
    </EmptyState></Panel>
  );
  if (rows.every((r) => r.left === 0)) return <Alert tone="info">{tr('Everything on this bill is already returned.')}</Alert>;
  return (
    <form onSubmit={send} className="grid gap-4">
      {/* after a lost answer the return may already be saved: it can only be sent again unchanged */}
      <fieldset disabled={lost || busy} className="contents">
        <Panel title={tr('What is coming back?')} action={<Button size="sm" onClick={() => setTyped(Object.fromEntries(rows.map((r) => [r.l.id, r.left ? plainQty(r.left) : ''])))}>{tr('Return everything')}</Button>}>
          <ul className="divide-y divide-line">{rows.map(({ l, text, left: rest, error }) => (
            <li key={l.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <div className="min-w-0"><p className="font-medium break-words">{l.name}</p><p className="text-sm text-ink-2">{tr(`${rest === 0 ? 'All returned' : `${showQty(rest)} ${l.unit} can be returned`} · ${rupees(l.taxable + l.cgst + l.sgst + l.igst)} for ${showQty(l.qty)}`)}</p>{error && <p id={`e-${l.id}`} className="text-sm text-err">{tr(error)}</p>}</div>
              <Input aria-label={tr(`Quantity of ${l.name} coming back`)} inputMode="decimal" autoComplete="off" disabled={rest === 0} placeholder="0" className="tnum w-24 text-right" value={text} aria-invalid={!!error} aria-describedby={error ? `e-${l.id}` : undefined} onChange={(e) => setTyped({ ...typed, [l.id]: e.target.value })} />
            </li>
          ))}</ul>
        </Panel>
      </fieldset>
      <Panel><div className="grid gap-4 p-4">
        <fieldset disabled={lost || busy} className="grid gap-4">
          <Field label={tr('Reason')} htmlFor="reason"><Input id="reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder={tr('Wrong size, damaged…')} minLength={3} maxLength={200} required autoComplete="off" /></Field>
          <dl className="grid gap-1.5"><div className="flex justify-between"><dt className="text-ink-2">{tr('Value of the return')}</dt><dd data-testid="return-total" className="tnum font-semibold">{rupees(total)}</dd></div>
            {total > back && <div className="flex justify-between"><dt className="text-ink-2">{tr('Taken off what the customer owes')}</dt><dd className="tnum">{rupees(total - back)}</dd></div>}
            {back > 0 && <div className="flex justify-between text-md font-semibold"><dt>{tr('To give back')}</dt><dd className="tnum">{rupees(back)}</dd></div>}</dl>
          {back > 0 && <RefundField value={refund} set={setRefund} hasCustomer={bill.hasCustomer} />}
        </fieldset>
        <p className="text-sm text-ink-2">{tr('The items go back to stock. If something is damaged, ask the admin to take it out in Stock.')}</p>
        {problem && <Alert tone="err">{problem}</Alert>}
        <div className="flex justify-end gap-2"><Link className={buttonClass()} href={`/invoices/${bill.id}`}>{tr('Go back')}</Link><Button type="submit" variant="primary" disabled={busy || bad}>{busy ? tr('Saving…') : tr('Save return')}</Button></div>
      </div></Panel>
    </form>
  );
}
