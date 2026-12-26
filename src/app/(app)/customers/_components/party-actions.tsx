'use client';
import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Pencil, Plus } from 'lucide-react';
import { Alert, Button, Field, Input, Select, Textarea } from '@/components/ui';
import { ConfirmDialog, Drawer } from '@/components/ui/overlays';
import { gstinProblem, STATES } from '@/lib/gst';
import { rupees } from '@/lib/money';
import { saveParty, setPartyActive } from '@/server/actions/parties';
import type { PartyKind, PartyView } from '@/server/services/parties';
import { text, useSave } from '../../settings/_components/use-save';
import { useTr } from '@/i18n/client';

const word = (k: PartyKind) => (k === 'CUSTOMER' ? 'customer' : 'supplier');

/** "Add" without a party, "Edit" with one. */
export function PartyButton({ kind, party, admin }: { kind: PartyKind; party?: PartyView; admin: boolean }) {
  const tr = useTr();
  const [open, setOpen] = useState(false);
  return <>
    <Button variant={party ? 'secondary' : 'primary'} onClick={() => setOpen(true)}>{party ? <Pencil size={16} aria-hidden /> : <Plus size={16} aria-hidden />}{party ? tr('Edit') : tr(`Add ${word(kind)}`)}</Button>
    {open && <PartyDrawer kind={kind} party={party} admin={admin} onClose={() => setOpen(false)} />}
  </>;
}

function PartyDrawer({ kind, party, admin, onClose }: { kind: PartyKind; party?: PartyView; admin: boolean; onClose: () => void }) {
  const tr = useTr();
  const { run, busy, errors, message, field } = useSave(), router = useRouter();
  const [gstin, setGstin] = useState(party?.gstin ?? ''), [state, setState] = useState(party?.stateCode ?? '');
  const [dirty, setDirty] = useState(false), [ask, setAsk] = useState(false);
  const gstinFixed = !!party && !admin;
  const typeGstin = (v: string) => { setGstin(v); if (!gstinProblem(v)) setState(v.trim().slice(0, 2)); };
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget), opening = text(f, 'openingBalance').trim();
    run(() => saveParty({
      id: party?.id, kind, name: text(f, 'name'), phone: text(f, 'phone'), gstin, stateCode: state, address: text(f, 'address'),
      openingBalance: opening && text(f, 'side') === 'minus' ? `-${opening}` : opening, groupInviteOk: kind === 'CUSTOMER' ? f.has('groupInviteOk') : undefined,
    }), party ? 'Saved' : `${kind === 'CUSTOMER' ? 'Customer' : 'Supplier'} added`, (d) => { onClose(); if (!party) router.push(`/${word(kind)}s/${d.id}`); });
  }
  return (
    <Drawer title={party ? tr(`Edit ${word(kind)}`) : tr(`Add ${word(kind)}`)} onClose={() => (dirty ? setAsk(true) : onClose())} footer={ask ? (
      <div role="alert" className="flex flex-wrap items-center justify-between gap-2"><span className="text-sm">{tr('Close without saving your changes?')}</span>
        <span className="flex gap-2"><Button autoFocus onClick={() => setAsk(false)}>{tr('Keep editing')}</Button><Button variant="danger" onClick={onClose}>{tr('Discard changes')}</Button></span></div>
    ) : <div className="flex justify-end gap-2"><Button onClick={() => (dirty ? setAsk(true) : onClose())}>{tr('Cancel')}</Button><Button type="submit" form="party-form" variant="primary" disabled={busy}>{busy ? tr('Saving…') : tr('Save')}</Button></div>}>
      <form id="party-form" onSubmit={submit} onChange={() => { setDirty(true); setAsk(false); }} noValidate className="grid gap-4">
        {message && <Alert tone="err">{message}</Alert>}
        <Field label={tr('Name')} htmlFor="name" error={errors.name}><Input {...field('name')} defaultValue={party?.name} autoComplete="off" /></Field>
        <Field label={tr('Phone')} optional htmlFor="phone" error={errors.phone}><Input {...field('phone')} type="tel" inputMode="tel" defaultValue={party?.phone} autoComplete="off" /></Field>
        <Field label={tr('GSTIN')} optional htmlFor="gstin" error={errors.gstin} hint={gstinFixed ? tr('Only an Admin can change this') : tr('Only for a GST-registered business')}>
          <Input {...field('gstin')} value={gstin} onChange={(e) => typeGstin(e.target.value)} disabled={gstinFixed} autoComplete="off" className="uppercase" /></Field>
        <Field label={tr('State')} optional htmlFor="stateCode" error={errors.stateCode} hint={gstin ? tr('Taken from the GSTIN') : undefined}>
          <Select {...field('stateCode')} value={state} onChange={(e) => setState(e.target.value)} disabled={!!gstin}><option value="">{tr('Not given')}</option>
            {Object.entries(STATES).sort((a, b) => a[1].localeCompare(b[1])).map(([c, n]) => <option key={c} value={c}>{tr(n)}</option>)}</Select></Field>
        <Field label={tr('Address')} optional htmlFor="address" error={errors.address}><Textarea {...field('address')} defaultValue={party?.address} /></Field>
        {kind === 'CUSTOMER' && <label className="flex min-h-10 items-center gap-2.5"><input type="checkbox" name="groupInviteOk" defaultChecked={party?.groupInviteOk} className="size-4 shrink-0 accent-brand-500" />{tr('Customer agreed to receive our WhatsApp group invitation')}</label>}
        {!party && admin && <div className="grid grid-cols-2 items-start gap-4 border-t border-line pt-4">
          <Field label={tr('Opening balance (₹)')} optional htmlFor="openingBalance" error={errors.openingBalance} hint={tr('Old dues from before this app. It cannot be changed later.')}><Input {...field('openingBalance')} inputMode="decimal" className="tnum text-right" autoComplete="off" /></Field>
          <Field label={tr('Who owes')} htmlFor="side"><Select id="side" name="side"><option value="plus">{kind === 'CUSTOMER' ? tr('They owe us') : tr('We owe them')}</option><option value="minus">{kind === 'CUSTOMER' ? tr('We owe them') : tr('They owe us')}</option></Select></Field>
        </div>}
      </form>
    </Drawer>
  );
}

export function PartyActiveButton({ party }: { party: PartyView }) {
  const tr = useTr();
  const { run, busy } = useSave(), [ask, setAsk] = useState(false);
  const set = (active: boolean) => run(() => setPartyActive({ id: party.id, active }), `${party.name} is ${active ? 'active' : 'not active'} now`);
  if (!party.active) return <Button disabled={busy} onClick={() => set(true)}>{tr('Make active')}</Button>;
  return <>
    <Button disabled={busy} onClick={() => setAsk(true)}>{tr('Make inactive')}</Button>
    <ConfirmDialog open={ask} onClose={() => setAsk(false)} title={tr(`Make ${party.name} inactive?`)} confirmLabel={tr('Make inactive')} onConfirm={() => { setAsk(false); set(false); }}>{tr(`New bills can no longer be made for this ${word(party.kind)}. The history stays.`)}{party.balance !== 0 && tr(` There is still an open balance of ${rupees(Math.abs(party.balance))}.`)}
    </ConfirmDialog>
  </>;
}
export const PrintButton = () => { const tr = useTr(); return <Button variant="primary" onClick={() => window.print()}>{tr('Print')}</Button>; };
