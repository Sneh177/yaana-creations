'use client';
// Billing screen (UI_UX_GUIDELINES §7): find, bill lines, pay. The cursor always goes back to the search box, so a scanner just works.
import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Archive, Camera, CircleCheck, FileDown, Keyboard, Minus, Pause, Pencil, Percent, Plus, Printer, ScanBarcode, Trash2, UserPlus, X } from 'lucide-react';
import { Alert, Button, buttonClass, cn, EmptyState, Input, Kbd } from '@/components/ui';
import { Dialog, useToast } from '@/components/ui/overlays';
import { findByCode, ProductPicker } from '@/components/pickers';
import { ShareInvoice } from '@/components/share-invoice';
import { setInput, useScanner } from '@/components/use-scanner';
import { parseQty, plainQty, qty as showQty, rupees } from '@/lib/money';
import { shareText, waLink, waNumber } from '@/components/print/whatsapp';
import { finishBill, holdCart, resumeHeld } from '@/server/actions/billing';
import { findParties } from '@/server/actions/lookups';
import { saveParty } from '@/server/actions/parties';
import { createShareLink } from '@/server/actions/share';
import { waSendBill } from '@/server/actions/whatsapp';
import type { BillChange, FinishedBill } from '@/server/services/billing';
import type { SellableProduct } from '@/server/services/catalog';
import type { Result } from '@/server/errors';
import { CameraScan } from '../../products/_components/camera-scan';
import { addPriced, addProduct, applyChanges, billPayload, cartPayload, discountText, dropLine, EMPTY, fromHeld, inCart, lineAmount, loadCart, newCart, setLine, settle, storeCart, taxOf, totals, typedBuyer, type Cart, type Line, type Pay, type Shop } from './cart';
import { AddDialog, AskDialog, BillDiscountDialog, ChangesDialog, CustomerDialog, HeldDialog, LineDialog, ShortcutsDialog, UpiDialog } from './dialogs';
import { KEY_MODES, PayPanel } from './pay-panel';
import { ProductCards } from './product-cards';
import { useTr } from '@/i18n/client';

type Open = null | 'customer' | 'held' | 'discount' | 'keys' | 'camera' | 'clear' | 'upi' | { line: Line } | { add: SellableProduct } | { changes: BillChange[] };
interface Notice { tone: 'err' | 'warn' | 'info'; text: string; code?: string; link?: { href: string; label: string } }
interface Done extends FinishedBill { phone: string }

let audio: AudioContext | undefined;
function beep(good: boolean) {
  try {
    audio ??= new AudioContext(); const o = audio.createOscillator(), g = audio.createGain();
    o.frequency.value = good ? 880 : 220; g.gain.value = 0.05; o.connect(g).connect(audio.destination); o.start(); o.stop(audio.currentTime + (good ? 0.07 : 0.25));
  } catch { /* no sound on this device */ }
}
const Hint = ({ children }: { children: string }) => <span aria-hidden className="hidden text-xs font-normal opacity-70 lg:inline">{children}</span>;

function QtyBox({ line, onSet, onDone }: { line: Line; onSet: (q: number) => void; onDone: () => void }) {
  const tr = useTr();
  const [text, setText] = useState<string | null>(null);
  const save = () => { const q = text === null ? null : parseQty(text); if (q) onSet(q); setText(null); };
  return <input aria-label={tr(`Quantity of ${line.name}`)} inputMode="decimal" autoComplete="off" value={text ?? plainQty(line.qty)} onChange={(e) => setText(e.target.value)} onBlur={save}
    onFocus={(e) => { const box = e.currentTarget; setTimeout(() => box.select()); }}
    onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); save(); onDone(); } else if (e.key === 'Escape') { setText(null); onDone(); } }}
    className="tnum h-10 w-12 border-y border-line-strong bg-surface text-center font-semibold outline-none focus:bg-brand-50 md:h-8" />;
}

export function PosScreen({ products, heldCount, shop, userId, admin, canEditPrice, waConnected = false }: { products: SellableProduct[]; heldCount: number; shop: Shop; userId: string; admin: boolean; canEditPrice: boolean; waConnected?: boolean }) {
  const tr = useTr();
  const router = useRouter(), toast = useToast(), storage = `yc-cart-${userId}`;
  const [cart, setCart] = useState<Cart | null>(null); // null until read from this browser
  const [sel, setSel] = useState<string | null>(null), [open, setOpen] = useState<Open>(null), [notice, setNotice] = useState<Notice | null>(null);
  const [busy, setBusy] = useState<'' | 'finish' | 'hold' | 'open'>(''), [done, setDone] = useState<Done | null>(null);
  const search = useRef<HTMLInputElement>(null), share = useRef<HTMLDivElement>(null), rowRef = useRef<HTMLLIElement>(null), nameBox = useRef<HTMLInputElement>(null), lastAdd = useRef(0), working = useRef(false);

  useEffect(() => { setCart(loadCart(storage) ?? newCart()); }, [storage]);
  useEffect(() => { if (cart) storeCart(storage, cart); }, [cart, storage]);
  const focus = useCallback(() => { setTimeout(() => search.current?.focus()); }, []);
  const ready = cart !== null;
  useEffect(() => { if (ready && open === null) focus(); }, [open, ready, focus]);
  useEffect(() => { rowRef.current?.scrollIntoView({ block: 'nearest' }); }, [sel, cart?.lines.length]);

  const c = cart ?? EMPTY, bill = totals(c, shop), tax = taxOf(c, shop), total = bill.grandTotal, settled = settle(c.pay, total, !!c.customer || typedBuyer(c));
  const selected = c.lines.find((l) => l.key === sel) ?? c.lines.at(-1);
  const change = (f: (c: Cart) => Cart) => setCart((x) => (x && !working.current ? f(x) : x)); // the bill is frozen while it is being saved

  function add(p: SellableProduct, typed?: { qty: number; price: number }) {
    if (working.current || !cart) return;
    const r = typed ? addPriced(c, p, typed.qty, typed.price) : addProduct(c, p), n = inCart(r.cart, p.id);
    setCart(r.cart); setSel(r.key); setDone(null); lastAdd.current = Date.now(); beep(true);
    setNotice(shop.stockRule !== 'ALLOW' && n > p.stock ? { tone: 'warn', text: `${p.name}: only ${showQty(p.stock)} ${p.unit} in stock. Please check the shelf.` } : null);
  }
  function unknown(code: string) { beep(false); setNotice({ tone: 'warn', text: `No product has the barcode ${code}.`, code }); router.refresh(); }
  const scanned = (code: string) => { const p = findByCode(products, code); if (p) add(p); else unknown(code); };
  useScanner(search, scanned);
  // The product may have been added a moment ago, here or in another tab: it goes onto the bill as soon as the list has it.
  const arrived = useEffectEvent(() => { const p = notice?.code && findByCode(products, notice.code); if (p) add(p); });
  useEffect(() => { arrived(); }, [products]);
  useEffect(() => {
    if (!notice?.code) return;
    const look = () => router.refresh(); window.addEventListener('focus', look); return () => window.removeEventListener('focus', look);
  }, [notice?.code, router]);

  function step(l: Line, by: number) {
    const p = products.find((x) => x.id === l.productId);
    if (by > 0 && l.held && p) return add(p); // may need a new line at today's price
    if (l.qty + by > 0) change((x) => setLine(x, l.key, { qty: l.qty + by }));
  }
  function remove(l: Line) {
    const at = c.lines.indexOf(l), id = c.id; change((x) => dropLine(x, l.key)); setSel(c.lines[at + 1]?.key ?? c.lines[at - 1]?.key ?? null); focus();
    toast({ tone: 'info', message: `${l.name} removed`, action: { label: 'Undo', onClick: () => change((x) => (x.id === id && !x.lines.some((y) => y.key === l.key) ? { ...x, lines: x.lines.toSpliced(at, 0, l) } : x)) } });
  }
  function reset() { setCart(newCart()); setSel(null); setNotice(null); setOpen(null); setDone(null); focus(); }
  const setPay = (pay: Pay) => change((x) => ({ ...x, pay }));
  const printFirst = useRef(false); // the customer pays from the paper bill
  const print = (id: string, auto: boolean) => window.open(`/print/invoice/${id}?format=${shop.format}${auto ? '&auto=1' : ''}`, '_blank');

  /** Runs one save. The bill stays on the screen unless the server says it is saved. */
  async function save<T>(kind: 'finish' | 'hold', send: () => Promise<Result<T>>, good: (d: T) => void) {
    if (working.current) return;
    working.current = true; setBusy(kind); setNotice(null); setOpen(null);
    try {
      const r = await send();
      if (r.ok) return good(r.data);
      if (r.code === 'NEEDS_CONFIRM') return setOpen({ changes: r.details as BillChange[] });
      const saved = (r.details as { savedId?: string } | undefined)?.savedId;
      setNotice({ tone: 'err', text: saved ? r.message : `Nothing was saved, the bill is still here. ${r.message}`, link: saved ? { href: `/invoices/${saved}`, label: 'See the saved bill' } : r.code === 'SESSION_EXPIRED' ? { href: '/login?next=/pos', label: 'Sign in' } : undefined });
    } catch {
      setNotice({ tone: 'err', text: 'No answer from the server. The bill is still here. Please try again: it can never be saved twice.' });
    } finally { working.current = false; setBusy(''); focus(); }
  }
  const pick = (p: NonNullable<Cart['customer']>) => { change((x) => ({ ...x, customer: p, buyer: EMPTY.buyer, interState: undefined })); setNotice(null); setOpen(null); };
  /** A known number brings up its customer. */
  async function typePhone(phone: string) {
    change((x) => ({ ...x, buyer: { ...x.buyer, phone } }));
    const n = waNumber(phone)?.slice(2); if (!n) return;
    try { const r = await findParties({ kind: 'CUSTOMER', text: n }), p = r.ok && r.data.find((q) => q.phone === n); if (p) setCart((x) => (x && !x.customer && x.buyer.phone === phone && !working.current ? { ...x, customer: p, buyer: EMPTY.buyer, interState: undefined } : x)); } catch { /* looked up again when the bill is saved */ }
  }
  /** Turns a typed name or number into a customer: the one who has it already, or a new one. Safe to repeat. */
  async function withBuyer(x: Cart): Promise<Result<Cart>> {
    if (!typedBuyer(x)) return { ok: true, data: x };
    const phone = waNumber(x.buyer.phone)!.slice(2), name = x.buyer.name.trim() || phone;
    const found = await findParties({ kind: 'CUSTOMER', text: phone || name }); if (!found.ok) return found;
    let customer = found.data.find((p) => (phone ? p.phone === phone : p.name.toLowerCase() === name.toLowerCase()));
    if (!customer) {
      const made = await saveParty({ kind: 'CUSTOMER', name, phone, gstin: '', stateCode: '', address: x.buyer.address, openingBalance: '' }); if (!made.ok) return made;
      customer = { id: made.data.id, name, phone, gstin: '', stateCode: '', balance: 0 };
    }
    const data = { ...x, customer, buyer: EMPTY.buyer }; setCart(data); return { ok: true, data };
  }
  const badNumber = (x: Cart) => typedBuyer(x) && waNumber(x.buyer.phone) === null && (setNotice({ tone: 'warn', text: 'Enter a 10-digit mobile number' }), true);
  /** Sends the tab opened by Finish to WhatsApp with this bill; the person presses Send there. False = it did not open. */
  async function whatsapp(tab: Window | null, id: string, phone: string) {
    const number = waNumber(phone); if (!number) return true;
    if (!tab || tab.closed) return false;
    try { const r = await createShareLink({ invoiceId: id }); if (!r.ok) return false; tab.opener = null; tab.location.replace(waLink(number, shareText(r.data, window.location.origin, false))); return true; } catch { return false; }
  }
  function finish(o: { paid?: boolean; cart?: Cart } = {}) {
    const x = o.cart ?? c;
    if (working.current || !x.lines.length) return;
    if (settled.problem) return setNotice({ tone: 'warn', text: `${settled.problem}.` });
    if (badNumber(x)) return;
    if (!o.paid) printFirst.current = false;
    if (settled.upi && !o.paid) return setOpen('upi');
    const first = printFirst.current, upi = settled.upi;
    const phone = x.customer?.phone ?? x.buyer.phone;
    const hasMobile = Boolean(waNumber(phone));
    const tab = first || (!waConnected && hasMobile) ? window.open('', '_blank') : null; // opened inside the click: browsers block a tab that opens after the save
    if (tab) { tab.document.title = first ? tr('Print') : 'WhatsApp'; tab.document.body.textContent = tr('Saving bill…'); }
    let saved = false;
    void save('finish', async () => { const r = await withBuyer(x); if (!r.ok) return r; return finishBill(billPayload(r.data, shop, settled, total)); }, (d) => {
      reset(); setDone({ ...d, phone });
      saved = true; // the next scan must not wait for WhatsApp
      if (first) { // no WhatsApp yet: that bill says PAID
        const url = `/print/invoice/${d.id}?format=${shop.format}&pay=1`;
        if (tab && !tab.closed) { tab.opener = null; tab.location.replace(`${url}&auto=1`); }
        setNotice({ tone: 'warn', text: `Check that ${rupees(upi)} has arrived before the customer leaves. Not paid? The Admin must cancel this bill.`, link: { href: url, label: 'Print the bill to pay again' } });
        return router.refresh();
      }
      if (waConnected && hasMobile) {
        void waSendBill({ invoiceId: d.id, phone, origin: window.location.origin }).then((r) => {
          if (r.ok && r.data.sent) toast({ tone: 'ok', message: 'Bill and PDF sent on WhatsApp.' });
          else setNotice({ tone: 'info', text: 'Could not auto-send on WhatsApp. Press WhatsApp to send manually.' });
        }).catch(() => setNotice({ tone: 'info', text: 'Could not auto-send on WhatsApp. Press WhatsApp to send manually.' }));
      } else {
        void whatsapp(tab, d.id, phone).then((ok) => { if (!ok) { tab?.close(); setNotice({ tone: 'info', text: 'WhatsApp did not open. Allow pop-ups for this site, or press WhatsApp.' }); } });
      }
      if (shop.autoPrint && !print(d.id, true)) setNotice({ tone: 'info', text: 'The browser blocked the print window. Allow pop-ups for this site, or press Print.' });
      router.refresh(); // new stock figures
    }).finally(() => { if (!saved) tab?.close(); });
  }
  function hold() {
    if (!c.lines.length) return setNotice({ tone: 'info', text: 'Add an item first, then hold the bill.' });
    if (badNumber(c)) return;
    void save('hold', async () => { const r = await withBuyer(c); return r.ok ? holdCart(cartPayload(r.data)) : r; }, () => { reset(); toast({ tone: 'ok', message: 'Bill is on hold. Press F7 to open it.' }); router.refresh(); });
  }
  async function resume(id: string) {
    setOpen(null);
    if (c.lines.length) return setNotice({ tone: 'warn', text: 'Finish or hold this bill first, then open the held one.' });
    setBusy('open');
    try {
      const r = await resumeHeld({ id });
      if (r.ok) { setCart(fromHeld(id, r.data.cart, r.data.party)); setSel(null); setDone(null); setNotice(null); } else setNotice({ tone: 'warn', text: r.message });
    } catch { setNotice({ tone: 'err', text: 'No connection. The held bill is safe. Please try again.' }); } finally { setBusy(''); focus(); }
  }
  function accept(changes: BillChange[]) {
    const next = applyChanges(c, changes); setCart(next); setOpen(null);
    if (changes.every((x) => x.kind === 'STOCK')) return finish({ cart: next, paid: true });
    router.refresh(); setNotice({ tone: 'info', text: 'The bill was updated. Check the total, then finish.' });
  }
  /** One key typed alone in the empty search box: 1 or 2 payment, P/D/W/N after a bill. */
  function command(k: string) {
    if (/^[12]$/.test(k) && c.lines.length) setPay({ ...c.pay, mode: KEY_MODES[Number(k) - 1]! });
    else if (done && k === 'p') print(done.id, false); else if (done && k === 'd') window.open(`/api/invoices/${done.id}/pdf`, '_blank');
    else if (done && k === 'w') share.current?.querySelector('button')?.click(); else if (done && k === 'n') reset(); else return false;
    return true;
  }

  const onKey = useEffectEvent((e: KeyboardEvent) => {
    if (e.defaultPrevented && e.key !== 'F1') return; // F1 is also the shell's "go to Billing"
    if (document.querySelector('dialog[open]')) { if (/^F\d+$/.test(e.key)) e.preventDefault(); return; }
    const fn: Record<string, () => void> = {
      F1: () => (c.lines.length ? setOpen('clear') : reset()), F2: focus, F4: () => setOpen('customer'), F6: hold, F7: () => setOpen('held'), F8: () => { if (canEditPrice) setOpen('discount'); },
      F9: () => { if (shop.gstRegistered) change((x) => ({ ...x, isGst: !x.isGst })); }, F12: () => finish(),
    };
    if (fn[e.key] && !e.altKey && !e.ctrlKey) { e.preventDefault(); if (!e.repeat && !working.current) fn[e.key]!(); return; }
    if (e.key === 'Enter' && e.ctrlKey) { e.preventDefault(); if (!e.repeat) finish(); return; }
    if (e.ctrlKey || e.altKey || e.metaKey) return;
    const box = search.current, el = e.target as HTMLElement;
    if (el !== box && el.matches('input, select, textarea')) return;
    if (el !== box && e.key.length === 1 && e.key !== ' ' && !'+-='.includes(e.key)) box?.focus(); // a scan always lands in the search box
    if (el !== box && el.matches('button, a') && e.key === 'Enter') return; // the button's own Enter
    if (box?.value) return;
    const i = selected ? c.lines.indexOf(selected) : -1;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const l = c.lines[i + (e.key === 'ArrowDown' ? 1 : -1)]; if (l) setSel(l.key); }
    else if (selected && (e.key === '+' || e.key === '=')) { e.preventDefault(); step(selected, 1000); }
    else if (selected && e.key === '-') { e.preventDefault(); step(selected, -1000); }
    else if (selected && e.key === 'Delete') { e.preventDefault(); remove(selected); }
    else if (e.key === 'Escape') setNotice(null);
    else if (e.key === 'Enter' && !e.repeat) {
      e.preventDefault();
      if (Date.now() - lastAdd.current < 500) return; // a scanner that sends Enter twice must not finish the bill
      if (done && !c.lines.length) reset(); else finish();
    }
  });
  // A scanner types the next character within a few milliseconds; a person pressing one key does not.
  const alone = useEffectEvent((k: string) => {
    const box = search.current;
    if (!box || box.value !== k || document.activeElement !== box || document.querySelector('dialog[open]') || !command(k.toLowerCase())) return;
    setInput(box, ''); // the picker owns its text
  });
  useEffect(() => {
    let t: ReturnType<typeof setTimeout>;
    const down = (e: KeyboardEvent) => { onKey(e); clearTimeout(t); if (e.key.length === 1 && !e.repeat) t = setTimeout(() => alone(e.key), 350); };
    window.addEventListener('keydown', down); return () => { clearTimeout(t); window.removeEventListener('keydown', down); };
  }, []);

  const customer = c.customer, count = c.lines.length, showDone = done && !count ? done : null;
  return (
    <div className="lg:grid lg:h-full lg:grid-cols-[minmax(0,1fr)_430px]" aria-busy={!!busy}>
      <section aria-label={tr('Products')} className="flex min-w-0 flex-col lg:min-h-0">
        <div className="flex gap-2 px-4 pt-4 pb-3 lg:px-5">
          <ProductPicker products={products} onPick={add} onUnknown={unknown} inputRef={search} className="min-w-0 flex-1" />
          <Button className="md:h-10" onClick={() => setOpen('camera')} aria-label={tr('Scan with the camera')}><Camera size={18} aria-hidden /><span className="hidden sm:inline">{tr('Camera')}</span></Button>
        </div>
        <div className="max-h-[52dvh] overflow-y-auto px-4 pb-4 lg:max-h-none lg:min-h-0 lg:flex-1 lg:px-5">
          {products.length ? <ProductCards products={products} onPick={(p) => (canEditPrice ? setOpen({ add: p }) : add(p))} />
            : <EmptyState icon={ScanBarcode} title={tr('No products yet')}>{admin ? <Link href="/products" className="font-semibold text-brand-600 underline">{tr('Add your first product')}</Link> : tr('Ask the Admin to add products.')}</EmptyState>}
        </div>
        <div className="hidden items-center justify-between gap-3 border-t border-line px-5 py-2.5 text-sm text-ink-2 lg:flex">
          <span><Kbd>↑</Kbd> <Kbd>↓</Kbd> {tr('select ·')} <Kbd>+</Kbd> <Kbd>−</Kbd> {tr('quantity ·')} <Kbd>Del</Kbd> {tr('remove ·')} <Kbd>F1</Kbd> {tr('new bill')}</span>
          <button type="button" className="flex items-center gap-1.5 font-medium text-brand-600 hover:underline" onClick={() => setOpen('keys')}><Keyboard size={16} aria-hidden />{tr('Shortcuts')}</button>
        </div>
      </section>

      <div className="flex min-w-0 flex-col border-t border-line bg-surface lg:min-h-0 lg:overflow-y-auto lg:border-t-0 lg:border-l">
      <section aria-label={tr('Bill')} className={cn('flex min-w-0 flex-col', !showDone && 'lg:flex-1', !showDone && (notice ? 'lg:min-h-84' : 'lg:min-h-66'))}>
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2.5">
          {customer ? (
            <span className="flex h-10 max-w-full min-w-0 items-center gap-1 rounded-md border border-line-strong pl-3 md:h-9">
              <button type="button" className="min-w-0 truncate font-medium" onClick={() => setOpen('customer')}>{customer.name}{customer.balance > 0 && <span className="tnum font-normal text-ink-2"> {tr(`· owes ${rupees(customer.balance)}`)}</span>}</button>
              <button type="button" aria-label={tr('Remove the customer')} className="grid size-9 shrink-0 place-items-center text-ink-2 hover:text-ink" onClick={() => { change((x) => ({ ...x, customer: null, interState: undefined })); focus(); }}><X size={16} aria-hidden /></button>
            </span>
          ) : (
            <div className="grid basis-full grid-cols-2 gap-2">
              <Input type="tel" inputMode="tel" autoComplete="off" maxLength={16} className="tnum" aria-label={tr('Mobile number')} placeholder={tr('Mobile number')} value={c.buyer.phone} onChange={(e) => void typePhone(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); nameBox.current?.focus(); } }} />
              <Input ref={nameBox} autoComplete="off" maxLength={120} aria-label={tr('Customer name')} placeholder={tr('Customer name')} value={c.buyer.name} onChange={(e) => { const name = e.target.value; change((x) => ({ ...x, buyer: { ...x.buyer, name } })); }} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); focus(); } }} />
              {typedBuyer(c) && <Input autoComplete="off" maxLength={500} className="col-span-2" aria-label={tr('Address')} placeholder={tr('Address (optional)')} value={c.buyer.address} onChange={(e) => { const address = e.target.value; change((x) => ({ ...x, buyer: { ...x.buyer, address } })); }} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); focus(); } }} />}
            </div>
          )}
          {!customer && <Button className="flex-1 px-2" title={`${tr('Find customer')} (F4)`} aria-label={tr('Find customer')} onClick={() => setOpen('customer')}><UserPlus size={16} aria-hidden />{tr('Find')}</Button>}
          {shop.gstRegistered && <Button className="flex-1 px-2" title="F9" onClick={() => { change((x) => ({ ...x, isGst: !x.isGst })); focus(); }}>{c.isGst ? tr('GST bill') : tr('Bill without GST')}</Button>}
          {canEditPrice && <Button className="flex-1 px-2" title="F8" onClick={() => setOpen('discount')}><Percent size={16} aria-hidden />{c.billDiscount ? tr(`Discount ${discountText(c.billDiscount)}`) : tr('Discount')}</Button>}
          <Button className="flex-1 px-2" title="F6" onClick={hold} disabled={!!busy}><Pause size={16} aria-hidden />{tr('Hold')}</Button>
          <Button className="flex-1 px-2" title="F7" onClick={() => setOpen('held')}><Archive size={16} aria-hidden />{tr('Held')}{heldCount > 0 && ` (${heldCount})`}</Button>
        </div>
        {notice && (
          <div className="px-4 pt-3 pb-1"><Alert tone={notice.tone}><span>{tr(notice.text)}</span>{' '}
            {notice.code && admin && <Link href={`/products?new=${encodeURIComponent(notice.code)}`} target="_blank" className="font-semibold underline">{tr('Add as new product')}</Link>}
            {notice.link && <Link href={notice.link.href} className="font-semibold underline">{tr(notice.link.label)}</Link>}</Alert></div>
        )}
        {count === 0 ? !showDone && <EmptyState icon={ScanBarcode} title={tr('No items yet')}>{tr('Click a product, or scan its barcode.')}</EmptyState> : (
          <ul aria-label={tr('Items on this bill')} className="divide-y divide-line lg:min-h-0 lg:flex-1 lg:overflow-y-auto">
            {c.lines.map((l, i) => {
              const net = bill.lines[i]!.net, cur = l === selected;
              return (
                <li key={l.key} ref={cur ? rowRef : undefined} aria-current={cur || undefined} onClick={() => setSel(l.key)} className={cn('flex flex-wrap items-center gap-x-3 gap-y-1.5 border-l-3 px-4 py-2.5', cur ? 'border-brand-500 bg-brand-50' : 'border-transparent')}>
                  <div className="min-w-0 basis-full sm:max-lg:flex-1 sm:max-lg:basis-0">
                    <p className="font-medium break-words">{l.name}</p>
                    <p className="tnum text-sm text-ink-2">{rupees(l.price)} / {tr(l.unit)}{tax.isGst && l.gstRate > 0 && tr(` · GST ${l.gstRate / 100}%`)}{l.discount && <span className="text-ok"> {tr(`· ${discountText(l.discount)} off`)}</span>}{l.typed && tr(' · price changed')}{l.held && tr(' · held price')}</p>
                  </div>
                  <div className="flex">
                    <button type="button" aria-label={tr(`One less ${l.name}`)} disabled={l.qty <= 1000} onClick={() => step(l, -1000)} className="grid size-10 place-items-center rounded-l-md border border-line-strong bg-surface disabled:opacity-40 md:size-8"><Minus size={16} aria-hidden /></button>
                    <QtyBox line={l} onSet={(q) => change((x) => setLine(x, l.key, { qty: q }))} onDone={focus} />
                    <button type="button" aria-label={tr(`One more ${l.name}`)} onClick={() => step(l, 1000)} className="grid size-10 place-items-center rounded-r-md border border-line-strong bg-surface md:size-8"><Plus size={16} aria-hidden /></button>
                  </div>
                  <p className="tnum ml-auto w-24 text-right font-semibold">{net < lineAmount(l) && <s className="block text-xs font-normal text-ink-2">{rupees(lineAmount(l))}</s>}{rupees(net)}</p>
                  <span className="flex">
                    {canEditPrice && <button type="button" aria-label={tr(`Price and discount of ${l.name}`)} title={tr('Price and discount')} onClick={() => setOpen({ line: l })} className="grid size-10 place-items-center rounded-md text-ink-2 hover:bg-surface-2 md:size-8"><Pencil size={16} aria-hidden /></button>}
                    <button type="button" aria-label={tr(`Remove ${l.name}`)} title={tr('Remove')} onClick={() => remove(l)} className="grid size-10 place-items-center rounded-md text-ink-2 hover:bg-surface-2 md:size-8"><Trash2 size={16} aria-hidden /></button>
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section aria-label={tr('Payment')} className={cn('border-t border-line bg-bg', showDone ? 'lg:min-h-0 lg:flex-1 lg:overflow-y-auto' : 'lg:shrink-0')}>
        {showDone ? (
          <div className="grid gap-4 px-4 py-6 lg:px-5" role="status">
            <div className="grid justify-items-center gap-1 text-center"><CircleCheck size={36} className="text-ok" aria-hidden /><p className="text-lg font-semibold">{tr('Bill saved')}</p><p className="tnum text-ink-2">{showDone.number} · {rupees(showDone.grandTotal)}</p></div>
            {showDone.change > 0 && <div className="rounded-lg bg-ok-bg px-4 py-3 text-center text-ok"><p className="font-medium">{tr('Give back')}</p><p data-testid="change" className="tnum text-pay font-semibold">{rupees(showDone.change)}</p></div>}
            {showDone.stockWarnings.length > 0 && <Alert tone="warn">{tr(`Sold more than the stock shows: ${showDone.stockWarnings.join('. ')}.`)}</Alert>}
            <div className="grid grid-cols-2 gap-2 [&_button]:w-full">
              <Button onClick={() => print(showDone.id, false)}><Printer size={16} aria-hidden />{tr('Print')} <Hint>P</Hint></Button>
              <a className={buttonClass()} href={`/api/invoices/${showDone.id}/pdf`} target="_blank" rel="noopener"><FileDown size={16} aria-hidden />{tr('PDF')} <Hint>D</Hint></a>
              <div ref={share}><ShareInvoice invoiceId={showDone.id} phone={showDone.phone} /></div>
              <Link className={buttonClass()} href={`/invoices/${showDone.id}`}>{tr('See the bill')}</Link>
            </div>
            <Button variant="primary" size="xl" onClick={reset}>{tr('New bill')} <Hint>{tr('Enter')}</Hint></Button>
          </div>
        ) : <PayPanel bill={bill} isGst={tax.isGst} pay={c.pay} settled={settled} setPay={setPay} onFinish={() => finish()} />}
      </section>
      {!showDone && (
        <div className="sticky bottom-0 z-20 flex items-center gap-3 border-t border-line bg-surface px-4 py-3 lg:shrink-0 lg:border-t-0 lg:bg-bg lg:pt-0">
          <div className="min-w-0 flex-1 rounded-lg lg:bg-brand-900 lg:px-4 lg:py-1.5 lg:text-white"><p className="text-sm text-ink-2 lg:text-side-ink-2">{tr('To pay')}</p><p data-testid="payable" className="tnum text-lg font-semibold lg:text-pay">{rupees(total)}</p></div>
          <Button variant="primary" size="xl" disabled={!count || !!busy} onClick={() => finish()}>{busy === 'finish' ? tr('Saving bill…') : <>{tr('Finish')} <Hint>F12</Hint></>}</Button>
        </div>
      )}

      </div>

      {open === 'customer' && <CustomerDialog onClose={() => setOpen(null)} onPick={pick} />}
      {open === 'held' && <HeldDialog onOpen={resume} onClose={() => { setOpen(null); router.refresh(); }} />}
      {open === 'discount' && <BillDiscountDialog discount={c.billDiscount} onClose={() => setOpen(null)} onSave={(d) => { change((x) => ({ ...x, billDiscount: d })); setOpen(null); }} />}
      {open === 'keys' && <ShortcutsDialog onClose={() => setOpen(null)} />}
      {open === 'upi' && <UpiDialog shop={shop} amount={settled.upi} onClose={() => setOpen(null)} onYes={() => { printFirst.current = false; finish({ paid: true }); }} onPrint={() => { printFirst.current = true; finish({ paid: true }); }} />}
      {open === 'clear' && <AskDialog title={tr('Clear this bill?')} yes={tr('Clear and start new')} no={tr('Keep the bill')} danger onYes={reset} onClose={() => setOpen(null)}>{c.heldId ? tr('Your changes are lost. The held bill stays in Held bills.') : tr('The items on the screen are removed. To keep them for later, press F6 (Hold) instead.')}</AskDialog>}
      {open === 'camera' && <Dialog open onClose={() => setOpen(null)} title={tr('Scan with the camera')}><CameraScan onCode={(code) => { setOpen(null); scanned(code); }} /></Dialog>}
      {open !== null && typeof open === 'object' && 'add' in open && <AddDialog product={open.add} onClose={() => setOpen(null)} onAdd={(qty, price) => { setOpen(null); add(open.add, { qty, price }); }} />}
      {open !== null && typeof open === 'object' && 'line' in open && <LineDialog line={open.line} onClose={() => setOpen(null)} onSave={(v) => { change((x) => setLine(x, open.line.key, v)); setOpen(null); }} />}
      {open !== null && typeof open === 'object' && 'changes' in open && <ChangesDialog changes={open.changes} onClose={() => setOpen(null)} onYes={() => accept(open.changes)} />}
    </div>
  );
}
