'use client';
import { useState, type ChangeEvent, type FormEvent, type ReactNode } from 'react';
import { Alert, Button, buttonClass, Field, Input, Panel, Select, Textarea } from '@/components/ui';
import { gstinProblem, STATES } from '@/lib/gst';
import { saveBilling, saveOther, savePrinting, saveSeries, saveShop } from '@/server/actions/settings';
import type { Result } from '@/server/errors';
import type { getSeries, Settings } from '@/server/services/settings';
import { text, useSave } from './use-save';
import { useTr } from '@/i18n/client';

type Save = ReturnType<typeof useSave>;
function Form({ title, save, onSave, children }: { title: string; save: Save; onSave: (f: FormData) => Promise<Result<unknown>>; children: ReactNode }) {
  const tr = useTr();
  const submit = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); const f = new FormData(e.currentTarget); save.run(() => onSave(f), 'Saved'); };
  return <Panel title={title}><form onSubmit={submit} noValidate className="grid gap-4 p-4">
    {save.message && <Alert tone="err">{save.message}</Alert>}{children}
    <div><Button type="submit" variant="primary" disabled={save.busy}>{save.busy ? tr('Saving…') : tr('Save')}</Button></div>
  </form></Panel>;
}
function Tick({ name, label, hint, checked, onChange, disabled }: { name: string; label: string; hint?: string; checked: boolean; onChange?: (on: boolean) => void; disabled?: boolean }) {
  return <label className="flex min-h-10 items-start gap-2.5 py-1"><input type="checkbox" id={name} name={name} defaultChecked={checked} disabled={disabled} onChange={(e) => onChange?.(e.target.checked)} className="mt-0.5 size-4 shrink-0 accent-brand-500" /><span>{label}{hint && <span className="block text-sm text-ink-2">{hint}</span>}</span></label>;
}

export function ShopForm({ s }: { s: Settings }) {
  const tr = useTr();
  const save = useSave(), { errors, field } = save;
  const [gst, setGst] = useState(s.gstRegistered), [gstin, setGstin] = useState(s.gstin ?? ''), [state, setState] = useState(s.stateCode);
  return <>
    <Form title={tr('Shop')} save={save} onSave={(f) => saveShop({ name: text(f, 'name'), address: text(f, 'address'), stateCode: state, phone: text(f, 'phone'), email: text(f, 'email').trim(), gstRegistered: gst, gstin })}>
      <Field label={tr('Shop name')} htmlFor="name" error={errors.name}><Input {...field('name')} defaultValue={s.name} /></Field>
      <Field label={tr('Address')} optional htmlFor="address" error={errors.address}><Textarea {...field('address')} defaultValue={s.address ?? ''} /></Field>
      <div className="grid items-start gap-4 sm:grid-cols-2">
        <Field label={tr('Phone')} optional htmlFor="phone" error={errors.phone}><Input {...field('phone')} type="tel" defaultValue={s.phone ?? ''} /></Field>
        <Field label={tr('Email')} optional htmlFor="email" error={errors.email}><Input {...field('email')} type="email" defaultValue={s.email ?? ''} /></Field>
      </div>
      <Tick name="gstRegistered" label={tr('The shop is registered for GST')} hint={tr('Bills then show GST.')} checked={s.gstRegistered} onChange={setGst} />
      <div className="grid items-start gap-4 sm:grid-cols-2">
        <Field label={tr('GSTIN')} optional={!gst} htmlFor="gstin" error={errors.gstin}><Input {...field('gstin')} value={gstin} className="uppercase" onChange={(e) => { setGstin(e.target.value); if (!gstinProblem(e.target.value)) setState(e.target.value.trim().slice(0, 2)); }} /></Field>
        <Field label={tr('State')} htmlFor="stateCode" error={errors.stateCode} hint={gstin ? tr('Taken from the GSTIN') : undefined}><Select {...field('stateCode')} value={state} disabled={!!gstin} onChange={(e) => setState(e.target.value)}>{Object.entries(STATES).sort((a, b) => a[1].localeCompare(b[1])).map(([c, n]) => <option key={c} value={c}>{tr(n)}</option>)}</Select></Field>
      </div>
    </Form>
    <Logo has={!!s.logoMime} />
  </>;
}

function Logo({ has }: { has: boolean }) {
  const tr = useTr();
  const { run, busy, message } = useSave(), [version, setVersion] = useState(0);
  const send = (init: RequestInit, done: string) => run(async () => (await fetch('/settings/logo', init)).json() as Promise<Result<null>>, done, () => setVersion((v) => v + 1));
  const pick = (e: ChangeEvent<HTMLInputElement>) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) send({ method: 'POST', body: f }, 'Logo saved'); };
  return <Panel title={tr('Logo')}><div className="grid justify-items-start gap-3 p-4">
    {message && <Alert tone="err">{message}</Alert>}
    {/* eslint-disable-next-line @next/next/no-img-element */}
    {has ? <img src={`/settings/logo?v=${version}`} alt={tr('Shop logo')} className="h-auto w-auto max-h-24 max-w-60 rounded-md border border-line object-contain p-2" /> : <p className="text-ink-2">{tr('No logo yet.')}</p>}
    <div className="flex flex-wrap gap-2">
      <label className={buttonClass('secondary', 'md', 'cursor-pointer focus-within:outline-2 focus-within:outline-brand-500')}>{has ? tr('Change logo') : tr('Choose a logo')}<input type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={pick} className="sr-only" /></label>
      {has && <Button disabled={busy} onClick={() => send({ method: 'DELETE' }, 'Logo removed')}>{tr('Remove')}</Button>}
    </div>
    <p className="text-sm text-ink-2">{tr('PNG, JPEG or WebP, up to 1 MB.')}</p>
  </div></Panel>;
}

export function BillingForm({ s, pricesLocked }: { s: Settings; pricesLocked: boolean }) {
  const tr = useTr();
  const save = useSave(), [incl, setIncl] = useState(s.pricesIncludeTax);
  return <Form title={tr('Billing')} save={save} onSave={(f) => saveBilling({ pricesIncludeTax: incl, roundOffEnabled: f.has('roundOffEnabled'), negativeStock: text(f, 'negativeStock') as Settings['negativeStock'], staffCanEditPrice: f.has('staffCanEditPrice') })}>
    <Tick name="pricesIncludeTax" label={tr('Selling prices include GST')} checked={s.pricesIncludeTax} onChange={setIncl} disabled={pricesLocked} hint={pricesLocked ? tr('Fixed, because products exist: every price would change its meaning.') : tr('Decide this before adding products. It cannot change afterwards.')} />
    <Tick name="roundOffEnabled" label={tr('Round bills to the nearest rupee')} checked={s.roundOffEnabled} />
    <Tick name="staffCanEditPrice" label={tr('Billing Staff may change prices and give discounts')} checked={s.staffCanEditPrice} />
    <Field label={tr('Selling more than is in stock')} htmlFor="negativeStock" error={save.errors.negativeStock}><Select {...save.field('negativeStock')} defaultValue={s.negativeStock} className="max-w-80"><option value="WARN">{tr('Warn, then allow')}</option><option value="ALLOW">{tr('Allow without asking')}</option><option value="BLOCK">{tr('Do not allow')}</option></Select></Field>
  </Form>;
}

type SeriesInfo = Awaited<ReturnType<typeof getSeries>>;
export function SeriesPanel({ fy, list }: SeriesInfo) {
  const tr = useTr();
  return <Panel title={tr(`Document numbers, financial year ${fy}`)}><div className="divide-y divide-line">{list.map((x) => <SeriesRow key={x.type} x={x} />)}</div>
    <p className="border-t border-line px-4 py-3 text-sm text-ink-2">{tr('Numbers can have letters, digits, - and /. The next number can only go up. A new financial year starts again at 1 with the standard prefix.')}</p></Panel>;
}
function SeriesRow({ x }: { x: SeriesInfo['list'][number] }) {
  const tr = useTr();
  const save = useSave(), [prefix, setPrefix] = useState(x.prefix), [next, setNext] = useState(String(x.next)), id = (n: string) => `${x.type}-${n}`;
  return <form noValidate className="grid gap-3 p-4" onSubmit={(e) => { e.preventDefault(); save.run(() => saveSeries({ type: x.type, prefix, next }), 'Saved'); }}>
    <p className="font-semibold">{tr(x.label)} <span className="tnum font-normal text-ink-2">{tr(`· next: ${x.example}`)}</span></p>
    {save.message && <Alert tone="err">{save.message}</Alert>}
    <div className="flex flex-wrap items-start gap-3">
      <Field label={tr('Prefix')} htmlFor={id('prefix')} error={save.errors.prefix} hint={x.prefixLocked ? tr('Fixed: already used this year') : undefined}><Input id={id('prefix')} value={prefix} disabled={x.prefixLocked} aria-invalid={!!save.errors.prefix} onChange={(e) => setPrefix(e.target.value)} className="uppercase sm:w-44" /></Field>
      <Field label={tr('Next number')} htmlFor={id('next')} error={save.errors.next}><Input id={id('next')} value={next} inputMode="numeric" aria-invalid={!!save.errors.next} onChange={(e) => setNext(e.target.value)} className="tnum sm:w-32" /></Field>
      <Button type="submit" disabled={save.busy} className="h-10 sm:mt-6">{tr('Save')}</Button>
    </div>
  </form>;
}

export function PrintingForm({ s, layouts }: { s: Settings; layouts: Record<string, string> }) {
  const tr = useTr();
  const save = useSave(), { errors, field } = save;
  return <Form title={tr('Printing')} save={save} onSave={(f) => savePrinting({ receiptFormat: text(f, 'receiptFormat') as Settings['receiptFormat'], autoPrint: f.has('autoPrint'), invoiceFooter: text(f, 'invoiceFooter'), bankDetails: text(f, 'bankDetails'), upiId: text(f, 'upiId'), labelLayout: text(f, 'labelLayout') as 'A4_65' })}>
    <div className="grid items-start gap-4 sm:grid-cols-2">
      <Field label={tr('Bill size')} htmlFor="receiptFormat" error={errors.receiptFormat}><Select {...field('receiptFormat')} defaultValue={s.receiptFormat}><option value="THERMAL_80">{tr('Receipt printer, 80 mm')}</option><option value="THERMAL_58">{tr('Receipt printer, 58 mm')}</option><option value="A4">{tr('A4 paper')}</option></Select></Field>
      <Field label={tr('Label size')} htmlFor="labelLayout" error={errors.labelLayout}><Select {...field('labelLayout')} defaultValue={s.labelLayout}>{Object.entries(layouts).map(([k, v]) => <option key={k} value={k}>{tr(v)}</option>)}</Select></Field>
    </div>
    <Tick name="autoPrint" label={tr('Print as soon as a bill is saved')} checked={s.autoPrint} />
    <Field label={tr('Text under the bill')} optional htmlFor="invoiceFooter" error={errors.invoiceFooter} hint={tr('For example your exchange rules')}><Textarea {...field('invoiceFooter')} defaultValue={s.invoiceFooter ?? ''} /></Field>
    <Field label={tr('Bank details on the bill')} optional htmlFor="bankDetails" error={errors.bankDetails}><Textarea {...field('bankDetails')} defaultValue={s.bankDetails ?? ''} /></Field>
    <Field label={tr('UPI ID')} optional htmlFor="upiId" error={errors.upiId} hint={tr('Used for the payment QR code')}><Input {...field('upiId')} defaultValue={s.upiId ?? ''} autoCapitalize="none" /></Field>
  </Form>;
}

export function OtherForm({ s }: { s: Settings }) {
  const tr = useTr();
  const save = useSave(), { errors, field } = save;
  return <Form title={tr('WhatsApp and sign-out')} save={save} onSave={(f) => saveOther({ whatsappGroupUrl: text(f, 'whatsappGroupUrl'), sessionIdleMinutes: text(f, 'sessionIdleMinutes') })}>
    <Field label={tr('WhatsApp group link')} optional htmlFor="whatsappGroupUrl" error={errors.whatsappGroupUrl} hint={tr('Offered on a bill only when the customer agreed')}><Input {...field('whatsappGroupUrl')} type="url" defaultValue={s.whatsappGroupUrl ?? ''} placeholder={tr('https://chat.whatsapp.com/…')} /></Field>
    <Field label={tr('Sign out after this many minutes without use')} htmlFor="sessionIdleMinutes" error={errors.sessionIdleMinutes} hint={tr('30 to 1440 (24 hours)')}><Input {...field('sessionIdleMinutes')} inputMode="numeric" defaultValue={s.sessionIdleMinutes} className="tnum max-w-32" /></Field>
  </Form>;
}
