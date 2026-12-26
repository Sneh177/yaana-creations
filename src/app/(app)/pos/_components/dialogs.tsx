'use client';
// Short tasks on the billing screen. Every dialog puts the cursor where the cashier continues, so Enter does the obvious thing.
import { useEffect, useRef, useState, type FormEvent, type ReactNode, type RefObject } from 'react';
import { Archive, Printer, Trash2 } from 'lucide-react';
import { Alert, Button, EmptyState, Field, Input, Kbd, Select, Skeleton } from '@/components/ui';
import { Dialog } from '@/components/ui/overlays';
import { PartyPicker } from '@/components/pickers';
import { Thumb } from '@/components/thumb';
import { UpiQr } from '@/components/upi-qr';
import { STATES, type Discount } from '@/lib/gst';
import { fmtDateTime } from '@/lib/dates';
import { parsePaise, parsePercent, parseQty, plainPaise, qty as showQty, rupees } from '@/lib/money';
import { heldBills, removeHeld } from '@/server/actions/billing';
import { saveParty } from '@/server/actions/parties';
import type { BillChange, HeldBill } from '@/server/services/billing';
import type { SellableProduct } from '@/server/services/catalog';
import type { Customer, Line, Shop } from './cart';
import { useTr } from '@/i18n/client';

/** After showModal, which would otherwise focus the Close button. */
function useFocus<T extends HTMLElement>(): RefObject<T | null> {
  const ref = useRef<T>(null);
  useEffect(() => { const t = setTimeout(() => { ref.current?.focus(); if (ref.current instanceof HTMLInputElement) ref.current.select(); }); return () => clearTimeout(t); }, []);
  return ref;
}
const OFFLINE = 'No connection. Please try again.';

export function AskDialog({ title, children, yes, no, extra, danger, onYes, onClose }: { title: string; children: ReactNode; yes: string; no?: string; extra?: ReactNode; danger?: boolean; onYes: () => void; onClose: () => void }) {
  const ref = useFocus<HTMLButtonElement>(), tr = useTr();
  return <Dialog open onClose={onClose} title={title} footer={<><Button onClick={onClose}>{no ?? tr('Go back')}</Button>{extra}<Button ref={ref} variant={danger ? 'danger' : 'primary'} onClick={onYes}>{yes}</Button></>}><div className="grid gap-3 text-ink-2">{children}</div></Dialog>;
}

export function ChangesDialog({ changes, onYes, onClose }: { changes: BillChange[]; onYes: () => void; onClose: () => void }) {
  const tr = useTr();
  const stockOnly = changes.every((c) => c.kind === 'STOCK');
  return (
    <AskDialog title={stockOnly ? tr('Not enough stock') : tr('Something has changed')} yes={stockOnly ? tr('Sell anyway') : tr('Update the bill')} onYes={onYes} onClose={onClose}>
      <ul className="grid list-disc gap-1.5 pl-5 text-ink">{changes.map((c, i) => <li key={i}>{tr(c.text)}</li>)}</ul>
      <p>{stockOnly ? tr('Please check the shelf. Stock will go below zero.') : tr('Nothing was saved yet. Check the new total, then finish.')}</p>
    </AskDialog>
  );
}

export function UpiDialog({ shop, amount, onYes, onPrint, onClose }: { shop: Shop; amount: number; onYes: () => void; onPrint: () => void; onClose: () => void }) {
  const tr = useTr();
  return (
    <AskDialog title={tr(`Take ${rupees(amount)} by UPI`)} yes={tr('Money received')} extra={shop.upiId && <Button onClick={onPrint}><Printer size={16} aria-hidden />{tr('Print bill first')}</Button>} onYes={onYes} onClose={onClose}>
      {shop.upiId ? <UpiQr upiId={shop.upiId} name={shop.name} amount={amount} note="Shop bill" /> : <Alert tone="info">{tr('Add your UPI ID in Settings to show a QR code here.')}</Alert>}
      <p>{tr('Press “Money received” only after you see the money in your UPI app.')}</p>
      {shop.upiId && <p>{tr('To let the customer pay from the paper bill, press “Print bill first”.')}</p>}
    </AskDialog>
  );
}

export function CustomerDialog({ onPick, onClose }: { onPick: (c: Customer) => void; onClose: () => void }) {
  const tr = useTr();
  const find = useFocus<HTMLInputElement>(), [errors, setErrors] = useState<Record<string, string>>({}), [problem, setProblem] = useState(''), [busy, setBusy] = useState(false);
  async function add(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget), v = (k: string) => String(f.get(k) ?? '').trim(), gstin = v('gstin').toUpperCase();
    setBusy(true); setErrors({}); setProblem('');
    try {
      const r = await saveParty({ kind: 'CUSTOMER', name: v('name'), phone: v('phone'), gstin, stateCode: v('stateCode'), address: '', openingBalance: '' });
      if (r.ok) onPick({ id: r.data.id, name: v('name'), phone: v('phone'), gstin, stateCode: gstin ? gstin.slice(0, 2) : v('stateCode'), balance: 0 });
      else { setErrors(r.fieldErrors ?? {}); if (!r.fieldErrors) setProblem(r.message); }
    } catch { setProblem(OFFLINE); } finally { setBusy(false); }
  }
  const box = (name: string, label: string, optional = true, type?: string) => <Field label={label} optional={optional} htmlFor={`c-${name}`} error={errors[name]}><Input id={`c-${name}`} name={name} type={type} autoComplete="off" aria-invalid={!!errors[name]} /></Field>;
  return (
    <Dialog open onClose={onClose} title={tr('Customer')}>
      <div className="grid min-h-72 content-start gap-4">
        <PartyPicker kind="CUSTOMER" inputRef={find} onPick={onPick} />
        <form onSubmit={add} className="grid gap-3 border-t border-line pt-4">
          <h3 className="font-semibold">{tr('New customer')}</h3>
          {problem && <Alert tone="err">{problem}</Alert>}
          <div className="grid gap-3 sm:grid-cols-2">{box('name', 'Name', false)}{box('phone', 'Phone', true, 'tel')}{box('gstin', 'GSTIN')}
            <Field label={tr('State')} optional htmlFor="c-state" error={errors.stateCode}><Select id="c-state" name="stateCode" defaultValue=""><option value="">{tr('Same as the shop')}</option>{Object.entries(STATES).map(([c, n]) => <option key={c} value={c}>{tr(n)}</option>)}</Select></Field></div>
          <Button type="submit" variant="primary" disabled={busy} className="justify-self-end">{busy ? tr('Saving…') : tr('Save and use')}</Button>
        </form>
      </div>
    </Dialog>
  );
}

interface TypedDiscount { type: Discount['type']; text: string }
function DiscountFields({ value, set, error, focus }: { value: TypedDiscount; set: (v: TypedDiscount) => void; error?: string; focus?: RefObject<HTMLInputElement | null> }) {
  const tr = useTr();
  return (
    <Field label={tr('Discount')} optional htmlFor="d-value" error={error}>
      <div className="flex gap-2">
        <Input ref={focus} id="d-value" inputMode="decimal" autoComplete="off" className="tnum" value={value.text} aria-invalid={!!error} onChange={(e) => set({ ...value, text: e.target.value })} />
        <Select aria-label={tr('Discount in')} className="w-24" value={value.type} onChange={(e) => set({ ...value, type: e.target.value as Discount['type'] })}><option value="PERCENT">%</option><option value="AMOUNT">₹</option></Select>
      </div>
    </Field>
  );
}
const startDiscount = (d: Discount | null): TypedDiscount => ({ type: d?.type ?? 'PERCENT', text: d ? plainPaise(d.value).replace(/\.00$/, '') : '' });
/** undefined = not a valid discount */
function readDiscount(d: TypedDiscount): Discount | null | undefined {
  if (!d.text.trim()) return null;
  const value = d.type === 'PERCENT' ? parsePercent(d.text) : parsePaise(d.text);
  return value === null ? undefined : value ? { type: d.type, value } : null;
}
const BAD_DISCOUNT = 'Enter rupees like 50, or a percent from 0 to 100';

export function BillDiscountDialog({ discount, onSave, onClose }: { discount: Discount | null; onSave: (d: Discount | null) => void; onClose: () => void }) {
  const tr = useTr();
  const ref = useFocus<HTMLInputElement>(), [d, setD] = useState(startDiscount(discount)), [error, setError] = useState('');
  return (
    <Dialog open onClose={onClose} title={tr('Discount on the whole bill')}>
      <form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); const v = readDiscount(d); if (v === undefined) setError(BAD_DISCOUNT); else onSave(v); }}>
        <DiscountFields value={d} set={setD} error={error} focus={ref} /><Button type="submit" variant="primary" className="justify-self-end">{tr('Use discount')}</Button>
      </form>
    </Dialog>
  );
}

export function LineDialog({ line, onSave, onClose }: { line: Line; onSave: (c: Partial<Line>) => void; onClose: () => void }) {
  const tr = useTr();
  const ref = useFocus<HTMLInputElement>(), [price, setPrice] = useState(plainPaise(line.price)), [d, setD] = useState(startDiscount(line.discount)), [errors, setErrors] = useState<{ price?: string; discount?: string }>({});
  return (
    <Dialog open onClose={onClose} title={line.name}>
      <form className="grid gap-4" onSubmit={(e) => {
        e.preventDefault(); const p = parsePaise(price), v = readDiscount(d);
        if (p === null || v === undefined) return setErrors({ price: p === null ? 'Enter a price, like 120 or 99.50' : undefined, discount: v === undefined ? BAD_DISCOUNT : undefined });
        onSave({ price: p, typed: line.typed || p !== line.price, discount: v });
      }}>
        <Field label={tr(`Price for 1 ${line.unit} (₹)`)} htmlFor="l-price" error={errors.price}><Input ref={ref} id="l-price" inputMode="decimal" autoComplete="off" className="tnum" value={price} aria-invalid={!!errors.price} onChange={(e) => setPrice(e.target.value)} /></Field>
        <DiscountFields value={d} set={setD} error={errors.discount} /><Button type="submit" variant="primary" className="justify-self-end">{tr('Save')}</Button>
      </form>
    </Dialog>
  );
}

/** A product card was clicked: check or change the price, then add it. Enter adds one piece at the price shown. */
export function AddDialog({ product: p, onAdd, onClose }: { product: SellableProduct; onAdd: (qty: number, price: number) => void; onClose: () => void }) {
  const tr = useTr();
  const ref = useFocus<HTMLInputElement>(), [price, setPrice] = useState(plainPaise(p.price)), [qty, setQty] = useState('1'), [errors, setErrors] = useState<{ price?: string; qty?: string }>({});
  return (
    <Dialog open onClose={onClose} title={p.name}>
      <form className="grid gap-4" onSubmit={(e) => {
        e.preventDefault(); const amount = parsePaise(price), n = parseQty(qty);
        if (amount === null || !n) return setErrors({ price: amount === null ? 'Enter a price, like 120 or 99.50' : undefined, qty: n ? undefined : 'Enter a quantity, like 1 or 2' });
        onAdd(n, amount);
      }}>
        <div className="flex items-center gap-4"><Thumb id={p.id} image={p.image} className="size-24" />
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">{p.mrp !== null && <><dt className="text-ink-2">{tr('MRP')}</dt><dd className="tnum">{rupees(p.mrp)}</dd></>}<dt className="text-ink-2">{tr('Selling price')}</dt><dd className="tnum font-semibold">{rupees(p.price)}</dd><dt className="text-ink-2">{tr('In stock')}</dt><dd className="tnum">{showQty(p.stock)} {tr(p.unit)}</dd></dl></div>
        <div className="grid grid-cols-2 items-start gap-4">
          <Field label={tr('Price on this bill (₹)')} htmlFor="a-price" error={errors.price}><Input ref={ref} id="a-price" inputMode="decimal" autoComplete="off" className="tnum" value={price} aria-invalid={!!errors.price} onChange={(e) => setPrice(e.target.value)} /></Field>
          <Field label={tr('Quantity')} htmlFor="a-qty" error={errors.qty}><Input id="a-qty" inputMode="decimal" autoComplete="off" className="tnum" value={qty} aria-invalid={!!errors.qty} onChange={(e) => setQty(e.target.value)} /></Field>
        </div>
        <Button type="submit" variant="primary" size="lg">{tr('Add to bill')}</Button>
      </form>
    </Dialog>
  );
}

export function HeldDialog({ onOpen, onClose }: { onOpen: (id: string) => void; onClose: () => void }) {
  const tr = useTr();
  const [rows, setRows] = useState<HeldBill[] | null>(null), [problem, setProblem] = useState(''), [ask, setAsk] = useState<string | null>(null), first = useRef<HTMLButtonElement>(null);
  useEffect(() => { heldBills().then((r) => (r.ok ? setRows(r.data) : setProblem(r.message)), () => setProblem(OFFLINE)); }, []);
  useEffect(() => { if (rows?.length) first.current?.focus(); }, [rows]);
  async function discard(id: string) {
    try { const r = await removeHeld({ id }); if (!r.ok) setProblem(r.message); setRows((x) => x?.filter((h) => h.id !== id) ?? null); } catch { setProblem(OFFLINE); }
    setAsk(null);
  }
  return (
    <Dialog open onClose={onClose} title={tr('Held bills')} size="lg">
      {problem && <Alert tone="err">{problem}</Alert>}
      {!rows ? !problem && <Skeleton className="h-24" /> : !rows.length ? <EmptyState icon={Archive} title={tr('No bills on hold')}>{tr('Press F6 to park a bill while you serve someone else.')}</EmptyState> : (
        <ul className="divide-y divide-line">{rows.map((h, i) => (
          <li key={h.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
            <div><p className="font-medium">{h.customer || tr('Walk-in customer')} · <span className="tnum">{rupees(h.total)}</span></p><p className="text-sm text-ink-2">{h.items} {h.items === 1 ? tr('item') : tr('items')} · {fmtDateTime(h.at)} · {h.by}</p></div>
            <span className="flex gap-2">{ask === h.id ? <><Button onClick={() => setAsk(null)}>{tr('Keep it')}</Button><Button variant="danger" onClick={() => discard(h.id)}>{tr('Yes, discard')}</Button></>
              : <><Button variant="ghost" aria-label={tr(`Discard the held bill of ${rupees(h.total)}`)} onClick={() => setAsk(h.id)}><Trash2 size={16} aria-hidden /></Button><Button ref={i === 0 ? first : undefined} variant="primary" onClick={() => onOpen(h.id)}>{tr('Open')}</Button></>}</span>
          </li>
        ))}</ul>
      )}
    </Dialog>
  );
}

const KEYS: [string, string][] = [['F1', 'New bill'], ['F2', 'Search'], ['↑ ↓', 'Select a line'], ['+ −', 'Change quantity'], ['Del', 'Remove the line'], ['F4', 'Customer'], ['F6', 'Hold this bill'], ['F7', 'Held bills'], ['F8', 'Bill discount'], ['F9', 'With or without GST'], ['1 2', 'Cash or UPI'], ['Enter', 'Finish (when the search box is empty)'], ['F12', 'Finish from anywhere (or Ctrl + Enter)'], ['Esc', 'Close'], ['P D W', 'After a bill: print, PDF, WhatsApp']];
export function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  const tr = useTr();
  return <Dialog open onClose={onClose} title={tr('Keyboard shortcuts')}><dl className="grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-2">{KEYS.map(([k, t]) => <div key={k} className="contents"><dt><Kbd>{k}</Kbd></dt><dd>{tr(t)}</dd></div>)}</dl></Dialog>;
}
