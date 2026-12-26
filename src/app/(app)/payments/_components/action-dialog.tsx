'use client';
// One dialog for "fill in a little, then do it": cancel, return, add a supplier. Shows errors, blocks double clicks, and asks
// once more when the server answers NEEDS_CONFIRM.
import { useState, type FormEvent, type ReactNode } from 'react';
import type { Result } from '@/server/errors';
import { Alert, Button, Field, Textarea } from '@/components/ui';
import { Dialog } from '@/components/ui/overlays';
import { useTr } from '@/i18n/client';

export const OFFLINE: Extract<Result<never>, { ok: false }> = { ok: false, code: 'INTERNAL', message: 'The shop server could not be reached. Check the internet and press the button again.' };

export function ActionDialog<T>({ title, submitLabel, danger, size, run, onDone, onClose, children }: {
  title: string; submitLabel: string; danger?: boolean; size?: 'md' | 'lg'; run: (confirmed: boolean) => Promise<Result<T>>; onDone: (data: T) => void; onClose: () => void;
  children: (errors: Record<string, string>) => ReactNode;
}) {
  const tr = useTr();
  const [busy, setBusy] = useState(false), [failed, setFailed] = useState<Extract<Result<T>, { ok: false }> | null>(null);
  const ask = failed?.code === 'NEEDS_CONFIRM';
  const go = async (e: FormEvent) => {
    e.preventDefault(); e.stopPropagation();
    if (busy) return;
    setBusy(true);
    const r = await run(ask).catch(() => OFFLINE);
    setBusy(false);
    if (r.ok) onDone(r.data); else setFailed(r);
  };
  return (
    <Dialog open onClose={onClose} title={title} size={size}>
      <form onSubmit={go} onChange={() => { if (ask) setFailed(null); }} className="grid gap-4" noValidate>
        {children(failed?.fieldErrors ?? {})}
        {failed && <Alert tone={ask ? 'warn' : 'err'}>{tr(failed.message)}{ask && tr(' Continue anyway?')}</Alert>}
        <div className="flex justify-end gap-2"><Button onClick={onClose}>{tr('Close')}</Button><Button type="submit" variant={danger ? 'danger' : 'primary'} disabled={busy}>{busy ? tr('Saving…') : ask ? tr('Yes, continue') : submitLabel}</Button></div>
      </form>
    </Dialog>
  );
}

export function ReasonField({ value, onChange, error, placeholder }: { value: string; onChange: (s: string) => void; error?: string; placeholder?: string }) {
  const tr = useTr();
  return <Field label={tr('Reason')} htmlFor="reason" error={error}><Textarea id="reason" value={value} onChange={(e) => onChange(e.target.value)} aria-invalid={!!error} maxLength={200} placeholder={placeholder} /></Field>;
}
