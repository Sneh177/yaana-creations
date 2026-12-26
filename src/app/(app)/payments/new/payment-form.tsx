'use client';
import { DateInput } from '@/components/date-input';
import { useState, type FormEvent } from 'react';
import { Alert, Button, ButtonLink, buttonClass, Field, Input, PageHeader, Panel, Table, Td, Th } from '@/components/ui';
import { PartyPicker } from '@/components/pickers';
import { fmtDate } from '@/lib/dates';
import { parsePaise, plainPaise, rupees } from '@/lib/money';
import { loadDues, savePaid, saveReceived } from '@/server/actions/payments';
import type { PartyDues } from '@/server/services/payments';
import { OFFLINE } from '../_components/action-dialog';
import { CASH, HowFields, type Bank, type How } from '../_components/how-fields';
import { useTr } from '@/i18n/client';

export function PaymentForm({ kind, initial, banks, today }: { kind: 'CUSTOMER' | 'SUPPLIER'; initial: PartyDues | null; banks: Bank[]; today: string }) {
  const tr = useTr();
  const customer = kind === 'CUSTOMER', word = customer ? 'customer' : 'supplier';
  const [party, setParty] = useState(initial), [amount, setAmount] = useState(''), [date, setDate] = useState(today), [how, setHow] = useState<How>(CASH);
  const [own, setOwn] = useState<Record<string, string> | null>(null); // null = oldest first
  const [requestId, setRequestId] = useState(() => crypto.randomUUID()), [busy, setBusy] = useState(false), [errors, setErrors] = useState<Record<string, string>>({}), [message, setMessage] = useState(''), [saved, setSaved] = useState<{ id: string; text: string } | null>(null);

  const total = parsePaise(amount) ?? 0, auto: Record<string, number> = {};
  let left = total;
  for (const b of party?.bills ?? []) { auto[b.id] = Math.min(left, b.due); left -= auto[b.id]!; }
  const used = own ? Object.values(own).reduce((a, t) => a + (parsePaise(t) ?? 0), 0) : total - left, rest = total - used;

  const pick = async (partyId: string) => {
    const r = await loadDues({ kind, partyId }).catch(() => OFFLINE);
    if (r.ok) { setParty(r.data); setOwn(null); setMessage(''); } else setMessage(r.message);
  };
  const again = () => { setSaved(null); setParty(null); setAmount(''); setOwn(null); setHow(CASH); setRequestId(crypto.randomUUID()); };
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || !party) return;
    setBusy(true); setMessage(''); setErrors({});
    const allocations = own && Object.entries(own).filter(([, t]) => t.trim()).map(([billId, t]) => ({ billId, amount: t }));
    const r = await (customer ? saveReceived : savePaid)({ clientRequestId: requestId, partyId: party.id, date, amount, ...how, allocations }).catch(() => OFFLINE);
    setBusy(false);
    if (r.ok) setSaved({ id: r.data.id, text: `${rupees(total)} ${customer ? 'received from' : 'paid to'} ${party.name}` });
    else { setErrors(r.fieldErrors ?? {}); setMessage(r.message); }
  };

  if (saved) {
    return (
      <div className="mx-auto max-w-2xl">
        <PageHeader title={customer ? tr('Money received') : tr('Supplier paid')} />
        <Alert tone="ok">{tr(saved.text)}</Alert>
        <div className="mt-4 flex flex-wrap gap-2"><a className={buttonClass('primary')} href={`/print/receipt/${saved.id}?auto=1`} target="_blank">{tr('Print receipt')}</a><Button onClick={again}>{tr('Another payment')}</Button><ButtonLink href="/payments">{tr('All payments')}</ButtonLink></div>
      </div>
    );
  }
  return (
    <form onSubmit={save} noValidate className="mx-auto grid max-w-3xl grid-cols-1 gap-4">
      <PageHeader title={customer ? tr('Receive money') : tr('Pay a supplier')} />
      {party ? (
        <Panel className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div><p className="text-md font-semibold">{party.name}</p><p className="text-sm text-ink-2">{party.phone}</p></div>
          <div className="flex items-center gap-4"><p className="text-right"><span className="block text-sm text-ink-2">{party.balance < 0 ? tr('Advance') : customer ? tr('Owes us') : tr('We owe')}</span><span className="tnum text-lg font-semibold">{rupees(Math.abs(party.balance))}</span></p><Button onClick={() => setParty(null)}>{tr('Change')}</Button></div>
        </Panel>
      ) : <PartyPicker kind={kind} autoFocus onPick={(p) => pick(p.id)} />}
      {party && (
        <>
          <Panel className="grid gap-4 p-4 sm:grid-cols-2">
            <Field label={tr('Amount (₹)')} htmlFor="amount" error={errors.amount}><Input id="amount" inputMode="decimal" autoFocus value={amount} onChange={(e) => setAmount(e.target.value)} aria-invalid={!!errors.amount} /></Field>
            <Field label={tr('Date')} htmlFor="date" error={errors.date}><DateInput id="date" max={today} value={date} onChange={setDate} required aria-invalid={!!errors.date} /></Field>
            <HowFields value={how} onChange={setHow} banks={banks} />
            {party.balance > 0 && total !== party.balance && <div className="self-end"><Button onClick={() => setAmount(plainPaise(party.balance))}>{tr(`Full balance ${rupees(party.balance)}`)}</Button></div>}
          </Panel>
          {party.bills.length > 0 && (
            <Panel title={tr('Unpaid bills')} action={<Button size="sm" onClick={() => setOwn(own ? null : Object.fromEntries(party.bills.map((b) => [b.id, auto[b.id] ? plainPaise(auto[b.id]!) : ''])))}>{own ? tr('Oldest bills first') : tr('Choose bills myself')}</Button>}>
              <Table label={tr('Unpaid bills')} head={<><Th>{tr('Bill')}</Th><Th>{tr('Date')}</Th><Th num>{tr('Due')}</Th><Th num>{tr('This payment')}</Th></>}>
                {party.bills.map((b) => {
                  const bad = !!own?.[b.id]?.trim() && (parsePaise(own[b.id]!) ?? Infinity) > b.due;
                  return (
                    <tr key={b.id}><Td className="font-medium">{b.number}{b.ref && <span className="block text-xs text-ink-2">{b.ref}</span>}</Td><Td className="whitespace-nowrap">{fmtDate(b.date)}</Td><Td num>{rupees(b.due)}</Td>
                      <Td num>{own ? <Input aria-label={tr(`Amount for ${b.number}`)} inputMode="decimal" className="ml-auto w-28 text-right" aria-invalid={bad} value={own[b.id] ?? ''} onChange={(e) => setOwn({ ...own, [b.id]: e.target.value })} /> : auto[b.id] ? rupees(auto[b.id]!) : '–'}</Td></tr>
                  );
                })}
              </Table>
            </Panel>
          )}
          {total > 0 && rest > 0 && <Alert tone="info">{tr(`${rupees(rest)} is not for a bill. It stays on the ${word}'s balance.`)}</Alert>}
          {rest < 0 && <Alert tone="warn">{tr(`The bills add up to ${rupees(-rest)} more than the payment.`)}</Alert>}
        </>
      )}
      {message && <Alert tone="err">{message}</Alert>}
      {party && <div className="flex justify-end gap-2"><ButtonLink href="/payments">{tr('Close')}</ButtonLink><Button type="submit" variant="primary" size="lg" disabled={busy || rest < 0}>{busy ? tr('Saving…') : customer ? tr('Save money received') : tr('Save payment')}</Button></div>}
    </form>
  );
}
