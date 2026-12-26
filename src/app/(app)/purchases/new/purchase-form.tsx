'use client';
import { DateInput } from '@/components/date-input';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ShoppingBag, Trash2 } from 'lucide-react';
import { Alert, Button, ButtonLink, EmptyState, Field, Input, PageHeader, Panel, Select, Skeleton } from '@/components/ui';
import { ConfirmDialog, useToast } from '@/components/ui/overlays';
import { findByCode, PartyPicker, ProductPicker } from '@/components/pickers';
import { useScanner } from '@/components/use-scanner';
import { calcBill } from '@/lib/gst';
import { parsePaise, parsePercent, parseQty, percent, plainPaise, plainQty, rupees } from '@/lib/money';
import { savePurchase } from '@/server/actions/purchases';
import type { SellableProduct } from '@/server/services/catalog';
import { OFFLINE } from '../../payments/_components/action-dialog';
import { CASH, HowFields, type Bank, type How } from '../../payments/_components/how-fields';
import { SupplierDialog, type Supplier } from './supplier-dialog';
import { useTr } from '@/i18n/client';

type Box = 'qty' | 'price' | 'discount' | 'gstRate';
type Line = { productId: string; name: string; unit: string } & Record<Box, string>;
const Row = ({ label, value, strong }: { label: string; value: string; strong?: boolean }) => <div className={strong ? 'flex justify-between text-md font-semibold' : 'flex justify-between text-ink-2'}><dt>{label}</dt><dd className="tnum">{value}</dd></div>;

type Pay = 'LATER' | 'FULL' | 'PART';
interface Draft { requestId: string; supplier: Supplier | null; billNo: string; date: string; lines: Line[]; notClaimable: boolean; billTotal: string; pay: Pay; part: string; how: How }
interface Props { products: SellableProduct[]; lastPrices: Record<string, number>; banks: Bank[]; today: string; shop: { gstRegistered: boolean; stateCode: string } }

function readDraft(key: string): Draft | null {
  try { const d = JSON.parse(sessionStorage.getItem(key) ?? 'null') as Draft | null; return d?.requestId && Array.isArray(d.lines) && d.how ? d : null; } catch { return null; }
}
/** What was typed stays in this tab until it is saved or closed on purpose: Back, a reload or signing in again loses nothing. */
export function PurchaseForm({ userId, ...p }: Props & { userId: string }) {
  const tr = useTr();
  const key = `yc-purchase-${userId}`, [start, setStart] = useState<{ n: number; draft: Draft | null } | null>(null); // null until read from this tab
  useEffect(() => setStart({ n: 0, draft: readDraft(key) }), [key]);
  const drop = () => { try { sessionStorage.removeItem(key); } catch { /* storage is off */ } };
  if (!start) return <div className="mx-auto max-w-[1280px]"><PageHeader title={tr('New purchase')} /><Skeleton className="h-72" /></div>;
  return <Editor key={start.n} {...p} draft={start.draft} store={(d) => { try { if (d) sessionStorage.setItem(key, JSON.stringify(d)); else drop(); } catch { /* storage is off: the form still works */ } }} onRestart={() => { drop(); setStart({ n: start.n + 1, draft: null }); }} />;
}

function Editor({ products, lastPrices, banks, today, shop, draft, store, onRestart }: Props & { draft: Draft | null; store: (d: Draft | null) => void; onRestart: () => void }) {
  const tr = useTr();
  const router = useRouter(), toast = useToast(), scan = useRef<HTMLInputElement>(null), [requestId] = useState(() => draft?.requestId ?? crypto.randomUUID());
  const [supplier, setSupplier] = useState(draft?.supplier ?? null), [adding, setAdding] = useState(false), [billNo, setBillNo] = useState(draft?.billNo ?? ''), [date, setDate] = useState(draft?.date ?? today);
  const [lines, setLines] = useState(draft?.lines ?? []), [notClaimable, setNotClaimable] = useState(draft?.notClaimable ?? false), [billTotal, setBillTotal] = useState(draft?.billTotal ?? '');
  const [pay, setPay] = useState<Pay>(draft?.pay ?? 'LATER'), [part, setPart] = useState(draft?.part ?? ''), [how, setHow] = useState(draft?.how ?? CASH), [restart, setRestart] = useState(false), [leave, setLeave] = useState(false), saved = useRef(false);
  useEffect(() => { if (!saved.current) store(supplier || billNo || lines.length ? { requestId, supplier, billNo, date, lines, notClaimable, billTotal, pay, part, how } : null); });
  const [busy, setBusy] = useState(false), [errors, setErrors] = useState<Record<string, string>>({}), [message, setMessage] = useState(''), [ask, setAsk] = useState('');

  // Same arithmetic as the server; the server recomputes everything.
  const bill = calcBill({
    isGst: true, interState: !!supplier?.stateCode && supplier.stateCode !== shop.stateCode, pricesIncludeTax: false, roundOff: false,
    lines: lines.map((l) => ({ qty: parseQty(l.qty) ?? 0, unitPrice: parsePaise(l.price) ?? 0, gstRate: parsePercent(l.gstRate) ?? 0, discount: { type: 'AMOUNT', value: parsePaise(l.discount) ?? 0 } })),
  });
  const typed = billTotal.trim() ? parsePaise(billTotal) : null, roundOff = typed === null ? 0 : typed - bill.grandTotal, off = Math.abs(roundOff) > 100, total = off ? bill.grandTotal : bill.grandTotal + roundOff;

  const add = (p: SellableProduct) => setLines((all) => {
    const i = all.findIndex((l) => l.productId === p.id);
    if (i >= 0) return all.map((l, n) => (n === i ? { ...l, qty: plainQty((parseQty(l.qty) ?? 0) + 1000) } : l)); // scanned again: one more
    return [...all, { productId: p.id, name: p.name, unit: p.unit, qty: '1', price: p.id in lastPrices ? plainPaise(lastPrices[p.id]!) : '', discount: '', gstRate: percent(p.gstRate).replace('%', '') }];
  });

  const unknown = (code: string) => toast({ tone: 'err', message: `No product has the code ${code}. Add it in Products first.` });
  useScanner(scan, (code) => { const p = findByCode(products, code); if (p) add(p); else unknown(code); });

  const save = async (confirmDuplicate: boolean) => {
    if (busy) return;
    if (!supplier) { setMessage('Choose the supplier first.'); return; }
    setBusy(true); setMessage(''); setErrors({}); setAsk('');
    const r = await savePurchase({
      clientRequestId: requestId, supplierId: supplier.id, supplierBillNo: billNo, billDate: date, gstNotClaimable: shop.gstRegistered && notClaimable, billTotal, confirmDuplicate,
      lines: lines.map(({ productId, qty, price, discount, gstRate }) => ({ productId, qty, price, discount, gstRate })),
      payment: pay === 'LATER' ? null : { ...how, amount: pay === 'FULL' ? plainPaise(total) : part },
    }).catch(() => OFFLINE);
    if (r.ok) { saved.current = true; store(null); toast({ tone: 'ok', message: `${r.data.number} saved. Stock is updated.` }); router.push(`/purchases/${r.data.id}`); return; } // stays busy until the page changes
    setBusy(false);
    if (r.code === 'NEEDS_CONFIRM') setAsk(r.message); else { setErrors(r.fieldErrors ?? {}); setMessage(r.message); }
  };

  const box = (l: Line, i: number, k: Box, label: string) => {
    const id = `l${i}-${k}`, error = errors[`lines.${i}.${k}`];
    return (
      <div className="grid gap-1">
        <label htmlFor={id} className="text-xs text-ink-2">{label}<span className="sr-only"> {tr(`for ${l.name}`)}</span></label>
        <Input id={id} inputMode="decimal" autoComplete="off" className="text-right" value={l[k]} aria-invalid={!!error} onChange={(e) => setLines(lines.map((x, n) => (n === i ? { ...x, [k]: e.target.value } : x)))} />
        {error && <p className="text-xs text-err">{tr(error)}</p>}
      </div>
    );
  };

  // No <form>: only the Save button saves, because a scanner sends Enter after every code.
  return (
    <div className="mx-auto max-w-[1280px]">
      <PageHeader title={tr('New purchase')} />
      {draft && <div className="mb-4"><Alert tone="info"><span className="flex flex-wrap items-center gap-3">{tr('This purchase is not saved yet. You can go on where you stopped.')}<Button size="sm" onClick={() => setRestart(true)}>{tr('Start again')}</Button></span></Alert></div>}
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="grid min-w-0 gap-4">
          <Panel className="grid gap-4 p-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              {supplier ? <div className="flex items-center justify-between gap-3"><p><span className="block text-sm text-ink-2">{tr('Supplier')}</span><span className="text-md font-semibold">{supplier.name}</span></p><Button onClick={() => setSupplier(null)}>{tr('Change')}</Button></div>
                : <div className="flex gap-2"><PartyPicker kind="SUPPLIER" autoFocus className="min-w-0 flex-1" onPick={(p) => { setSupplier(p); setMessage(''); }} /><Button onClick={() => setAdding(true)} className="md:h-10">{tr('New supplier')}</Button></div>}
            </div>
            <Field label={tr('Supplier\'s bill number')} optional htmlFor="billNo" error={errors.supplierBillNo}><Input id="billNo" value={billNo} maxLength={40} onChange={(e) => setBillNo(e.target.value)} /></Field>
            <Field label={tr('Bill date')} htmlFor="billDate" error={errors.billDate}><DateInput id="billDate" max={today} value={date} onChange={setDate} required aria-invalid={!!errors.billDate} /></Field>
          </Panel>
          <Panel title={tr('Items')}>
            <div className="border-b border-line p-4"><ProductPicker products={products} onPick={add} inputRef={scan} onUnknown={unknown} /></div>
            {lines.length === 0 ? <EmptyState icon={ShoppingBag} title={tr('No items yet')}>{tr('Scan or search the products on the supplier\'s bill.')}</EmptyState> : (
              <ul className="divide-y divide-line">
                {lines.map((l, i) => (
                  <li key={l.productId} className="grid grid-cols-2 items-start gap-3 p-4 md:grid-cols-[minmax(0,1fr)_84px_116px_96px_70px_110px_40px]">
                    <p className="col-span-2 self-center font-medium md:col-span-1">{l.name}<span className="block text-xs font-normal text-ink-2">{l.productId in lastPrices ? tr(`Last bought at ${rupees(lastPrices[l.productId]!)}`) : tr('Not bought before')}</span></p>
                    {box(l, i, 'qty', `Quantity (${l.unit})`)}{box(l, i, 'price', 'Price without GST')}{box(l, i, 'discount', 'Discount (₹)')}{box(l, i, 'gstRate', 'GST %')}
                    <p className="self-center md:text-right"><span className="block text-xs text-ink-2">{tr('With GST')}</span><span className="tnum font-semibold">{rupees(bill.lines[i]!.lineTotal)}</span></p>
                    <Button variant="ghost" aria-label={tr(`Remove ${l.name}`)} className="self-center justify-self-end px-2.5" onClick={() => { setLines(lines.filter((_, n) => n !== i)); setErrors({}); scan.current?.focus(); }}><Trash2 size={16} aria-hidden /></Button>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
        <Panel title={tr('Total')}>
          <div className="grid gap-4 p-4">
            <dl className="grid gap-1.5">
              <Row label={tr('Items')} value={rupees(bill.subTotal)} />
              {bill.discountTotal > 0 && <Row label={tr('Discount')} value={rupees(-bill.discountTotal)} />}
              {bill.igst > 0 ? <Row label={tr('IGST')} value={rupees(bill.igst)} /> : <><Row label={tr('CGST')} value={rupees(bill.cgst)} /><Row label={tr('SGST')} value={rupees(bill.sgst)} /></>}
              {roundOff !== 0 && !off && <Row label={tr('Round off')} value={rupees(roundOff)} />}
              <Row label={tr('Bill total')} value={rupees(total)} strong />
            </dl>
            <Field label={tr('Total on the supplier\'s bill (₹)')} optional htmlFor="billTotal" hint={tr('A difference up to ₹1 becomes round off')} error={off ? tr(`The items add up to ${rupees(bill.grandTotal)}`) : errors.billTotal}><Input id="billTotal" inputMode="decimal" value={billTotal} aria-invalid={off} onChange={(e) => setBillTotal(e.target.value)} /></Field>
            {shop.gstRegistered && <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={notClaimable} onChange={(e) => setNotClaimable(e.target.checked)} className="mt-0.5 size-4 accent-brand-500" /><span>{tr('GST on this bill cannot be claimed back')}<span className="block text-ink-2">{tr('The GST is added to the cost of the goods.')}</span></span></label>}
            <Field label={tr('Payment')} htmlFor="pay"><Select id="pay" value={pay} onChange={(e) => setPay(e.target.value as typeof pay)}><option value="LATER">{tr('Pay later')}</option><option value="FULL">{tr('Paid in full today')}</option><option value="PART">{tr('Part paid today')}</option></Select></Field>
            {pay === 'PART' && <Field label={tr('Paid today (₹)')} htmlFor="part" error={errors['payment.amount']}><Input id="part" inputMode="decimal" value={part} onChange={(e) => setPart(e.target.value)} aria-invalid={!!errors['payment.amount']} /></Field>}
            {pay !== 'LATER' && <HowFields value={how} onChange={setHow} banks={banks} />}
            {message && <Alert tone="err">{message}</Alert>}
            <Button variant="primary" size="lg" disabled={busy || lines.length === 0} onClick={() => save(false)}>{busy ? tr('Saving…') : tr('Save purchase')}</Button>
            <ButtonLink variant="ghost" href="/purchases" onClick={(e) => { if (lines.length) { e.preventDefault(); setLeave(true); } else { saved.current = true; store(null); } }}>{tr('Close without saving')}</ButtonLink>
          </div>
        </Panel>
      </div>
      {adding && <SupplierDialog onClose={() => setAdding(false)} onDone={(s) => { setSupplier(s); setAdding(false); setMessage(''); }} />}
      <ConfirmDialog open={restart || leave} danger onClose={() => { setRestart(false); setLeave(false); }} onConfirm={() => { if (leave) { saved.current = true; store(null); router.push('/purchases'); } else onRestart(); }} title={leave ? tr('Close without saving?') : tr('Start again?')} confirmLabel={tr('Remove everything')}>{tr('Everything typed for this purchase is removed. Nothing was added to stock.')}</ConfirmDialog>
      <ConfirmDialog open={!!ask} onClose={() => setAsk('')} onConfirm={() => save(true)} title={tr('Same bill twice?')} confirmLabel={tr('Save it again')}>{tr(`${ask} Save it only if this is really another bill.`)}</ConfirmDialog>
    </div>
  );
}
