'use client';
// Correct the stock of one product (STK-03, Admin only).
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import { Alert, Button, Field, Input, Select } from '@/components/ui';
import { Dialog, useToast } from '@/components/ui/overlays';
import { parseQty, qty } from '@/lib/money';
import { adjustStock } from '@/server/actions/stock-admin';
import type { ProductView } from '../products/_lib/rules';
import { useTr } from '@/i18n/client';

type Reason = Parameters<typeof adjustStock>[0]['reason'];
type Target = Pick<ProductView, 'id' | 'name' | 'unit' | 'stock'>;

export function AdjustDialog({ product: p, onClose }: { product: Target; onClose: () => void }) {
  const tr = useTr();
  const toast = useToast(), router = useRouter();
  const [requestId] = useState(() => crypto.randomUUID()); // pressing Save twice changes the stock once
  const [reason, setReason] = useState<Reason>('COUNT_CORRECTION'), [text, setText] = useState(''), [note, setNote] = useState('');
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [field, setField] = useState('');
  const count = reason === 'COUNT_CORRECTION', n = parseQty(text), after = n === null ? null : count ? n : p.stock + (reason === 'FOUND' ? n : -n);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setError(''); setField('');
    try {
      const r = await adjustStock({ productId: p.id, reason, qty: text, shown: p.stock, note, clientRequestId: requestId });
      if (r.ok) { toast({ tone: 'ok', message: `${p.name}: ${qty(r.data.stock)} ${p.unit} in stock` }); onClose(); router.refresh(); return; }
      if (r.fieldErrors?.qty) setField(r.fieldErrors.qty); else setError(r.message);
      if (r.code === 'CONFLICT') router.refresh();
    } catch { setError('No connection. Please try again.'); } finally { setBusy(false); }
  }
  return (
    <Dialog open onClose={onClose} title={tr('Adjust stock')} footer={<><Button onClick={onClose}>{tr('Cancel')}</Button><Button type="submit" form="adjust-form" variant="primary" disabled={busy}>{busy ? tr('Saving…') : tr('Save')}</Button></>}>
      <form id="adjust-form" noValidate onSubmit={save} className="grid gap-4">
        <p><span className="font-semibold">{p.name}</span><br /><span className="tnum text-ink-2">{tr(`${qty(p.stock)} ${p.unit} in stock now`)}</span></p>
        <Field label={tr('Reason')} htmlFor="adjust-reason"><Select id="adjust-reason" value={reason} onChange={(e) => { setReason(e.target.value as Reason); setField(''); }}>
          <option value="COUNT_CORRECTION">{tr('Count correction (I counted the shelf)')}</option><option value="DAMAGED">{tr('Damaged (take out)')}</option><option value="LOST">{tr('Lost (take out)')}</option><option value="FOUND">{tr('Found (add)')}</option></Select></Field>
        <Field label={count ? tr(`Counted quantity (${p.unit})`) : tr(`Quantity (${p.unit})`)} htmlFor="adjust-qty" error={field}
          hint={after === null ? undefined : tr(`Stock after saving: ${qty(after)} ${p.unit}`)}>
          <Input id="adjust-qty" inputMode="decimal" autoComplete="off" className="tnum text-right" value={text} aria-invalid={!!field} onChange={(e) => { setText(e.target.value); setField(''); }} /></Field>
        <Field label={tr('Note')} optional htmlFor="adjust-note"><Input id="adjust-note" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} /></Field>
        {error && <Alert tone="err">{tr(error)}</Alert>}
      </form>
    </Dialog>
  );
}

export function AdjustButton({ product }: { product: Target }) {
  const tr = useTr();
  const [open, setOpen] = useState(false);
  return <><Button onClick={() => setOpen(true)}><SlidersHorizontal size={16} aria-hidden />{tr('Adjust stock')}</Button>{open && <AdjustDialog product={product} onClose={() => setOpen(false)} />}</>;
}
