'use client';
// "Send on WhatsApp" for a finished bill: shows the message, then opens WhatsApp. The cashier presses Send there.
import { useState } from 'react';
import { Copy, MessageCircle } from 'lucide-react';
import { Alert, Button, buttonClass, Field, Input } from '@/components/ui';
import { Dialog, useToast } from '@/components/ui/overlays';
import { createShareLink, revokeShareLink } from '@/server/actions/share';
import type { ShareInfo } from '@/server/services/share';
import { shareText, waLink, waNumber } from './print/whatsapp';
import { useTr } from '@/i18n/client';

export function ShareInvoice({ invoiceId, phone }: { invoiceId: string; phone?: string }) {
  const tr = useTr();
  const toast = useToast();
  const [info, setInfo] = useState<(ShareInfo & { canRevoke: boolean }) | null>(null);
  const [busy, setBusy] = useState(false), [to, setTo] = useState(''), [invite, setInvite] = useState(false);

  async function open() {
    setBusy(true);
    try {
      const r = await createShareLink({ invoiceId });
      if (!r.ok) return toast({ tone: 'err', message: r.message });
      setTo(phone || r.data.phone); setInvite(false); setInfo(r.data);
    } catch { toast({ tone: 'err', message: 'No connection. Please try again.' }); } finally { setBusy(false); }
  }
  async function stop() {
    setBusy(true);
    try {
      const r = await revokeShareLink({ invoiceId });
      toast(r.ok ? { tone: 'ok', message: 'The link no longer works.' } : { tone: 'err', message: r.message });
      if (r.ok) setInfo(null);
    } catch { toast({ tone: 'err', message: 'No connection. Please try again.' }); } finally { setBusy(false); }
  }
  const number = waNumber(to), text = info ? shareText(info, window.location.origin, invite) : '';

  return (
    <>
      <Button onClick={open} disabled={busy}><MessageCircle size={16} aria-hidden />{tr('WhatsApp')}</Button>
      {info && (
        <Dialog open onClose={() => setInfo(null)} title={tr(`Send bill ${info.number}`)} footer={<>
          <Button onClick={() => navigator.clipboard.writeText(window.location.origin + info.path).then(() => toast({ tone: 'ok', message: 'Link copied.' }), () => toast({ tone: 'err', message: 'The link could not be copied.' }))}><Copy size={16} aria-hidden />{tr('Copy link')}</Button>
          {number === null ? <Button variant="primary" disabled>{tr('Open WhatsApp')}</Button>
            : <a className={buttonClass('primary')} href={waLink(number, text)} target="_blank" rel="noopener noreferrer">{tr('Open WhatsApp')}</a>}
        </>}>
          <div className="grid gap-4">
            <Field label={tr('Mobile number')} optional htmlFor="share-phone" error={number === null ? tr('Enter a 10-digit mobile number') : undefined} hint={tr('Leave empty to choose the contact in WhatsApp')}>
              <Input id="share-phone" type="tel" inputMode="tel" className="tnum" value={to} aria-invalid={number === null} onChange={(e) => setTo(e.target.value)} />
            </Field>
            {info.groupUrl && <label className="flex min-h-10 items-center gap-2.5"><input type="checkbox" className="size-4 accent-brand-500" checked={invite} onChange={(e) => setInvite(e.target.checked)} />{tr('Add the invitation to our WhatsApp group')}</label>}
            <div className="grid gap-1.5"><p className="text-sm font-medium">{tr('Message')}</p><p className="rounded-md bg-surface-2 px-3 py-2.5 text-sm break-words whitespace-pre-wrap">{text}</p></div>
            <Alert tone="info">{tr('WhatsApp opens with this message. Nothing is sent until you press Send there. Anyone with the link can see this bill.')}</Alert>
            {info.canRevoke && <Button size="sm" variant="ghost" className="justify-self-start" disabled={busy} onClick={stop}>{tr('Stop this link from working')}</Button>}
          </div>
        </Dialog>
      )}
    </>
  );
}
