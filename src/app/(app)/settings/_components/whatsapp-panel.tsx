'use client';
import { useEffect, useState } from 'react';
import { MessageCircle } from 'lucide-react';
import { Alert, Badge, Button, Panel } from '@/components/ui';
import { useToast } from '@/components/ui/overlays';
import { useTr } from '@/i18n/client';
import { waConnect, waDisconnect, waStatus } from '@/server/actions/whatsapp';
import type { WaStateView } from '@/server/services/whatsapp';

const STATUS_TONE = { connected: 'ok', qr: 'info', connecting: 'warn', disconnected: 'muted' } as const;
const STATUS_LABEL = { connected: 'Connected', qr: 'Scan QR', connecting: 'Connecting…', disconnected: 'Disconnected' } as const;

export function WhatsappPanel({ initial }: { initial: WaStateView }) {
  const tr = useTr();
  const toast = useToast();
  const [state, setState] = useState<WaStateView>(initial);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (state.status !== 'qr' && state.status !== 'connecting') return;
    const id = setInterval(() => {
      void waStatus().then((r) => {
        if (!r.ok) return;
        setState((prev) => {
          if (prev.status !== 'connected' && r.data.status === 'connected') toast({ tone: 'ok', message: 'WhatsApp connected.' });
          return r.data;
        });
      });
    }, 2000);
    return () => clearInterval(id);
  }, [state.status, toast]);

  async function connect() {
    setBusy(true);
    try {
      const r = await waConnect();
      if (r.ok) setState(r.data);
      else toast({ tone: 'err', message: r.message });
    } catch { toast({ tone: 'err', message: 'No connection. Please try again.' }); } finally { setBusy(false); }
  }

  async function disconnect() {
    setBusy(true);
    try {
      const r = await waDisconnect();
      if (r.ok) { setState(r.data); toast({ tone: 'ok', message: 'WhatsApp disconnected.' }); }
      else toast({ tone: 'err', message: r.message });
    } catch { toast({ tone: 'err', message: 'No connection. Please try again.' }); } finally { setBusy(false); }
  }

  return (
    <Panel
      title={<span className="flex items-center gap-2"><MessageCircle size={18} aria-hidden />{tr('WhatsApp auto-send')}</span>}
      action={<Badge tone={STATUS_TONE[state.status]}>{tr(STATUS_LABEL[state.status])}</Badge>}
    >
      <div className="grid gap-4 p-4">
        {state.lastError && <Alert tone="warn">{state.lastError}</Alert>}

        {state.status === 'disconnected' && (
          <>
            <p className="text-sm text-ink-2">{tr('Bills with a customer mobile number will be sent automatically with the PDF. Use a spare shop number, not your personal WhatsApp.')}</p>
            <div><Button variant="primary" onClick={connect} disabled={busy}>{tr('Connect WhatsApp')}</Button></div>
          </>
        )}

        {state.status === 'connecting' && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-ink-2">{tr('Connecting…')}</p>
            <Button onClick={disconnect} disabled={busy}>{tr('Cancel')}</Button>
          </div>
        )}

        {state.status === 'qr' && (
          <div className="grid gap-3 justify-items-start">
            <p className="text-sm text-ink-2">{tr('Open WhatsApp on your phone → Linked Devices → Link a Device → Scan this code.')}</p>
            {state.qrDataUrl && <img src={state.qrDataUrl} alt={tr('WhatsApp QR code')} className="size-56 rounded-md border border-line bg-white p-2" />}
            <Button onClick={disconnect} disabled={busy}>{tr('Cancel')}</Button>
          </div>
        )}

        {state.status === 'connected' && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-ink-2">{tr(`Connected as ${state.phone || 'WhatsApp'}. Bills with a customer mobile number are sent automatically with the PDF.`)}</p>
            <Button variant="secondary" onClick={disconnect} disabled={busy}>{tr('Disconnect')}</Button>
          </div>
        )}
      </div>
    </Panel>
  );
}
