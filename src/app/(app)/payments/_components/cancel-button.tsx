'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui';
import { useToast } from '@/components/ui/overlays';
import type { Result } from '@/server/errors';
import { ActionDialog, ReasonField } from './action-dialog';
import { useTr } from '@/i18n/client';

/** Cancel with a reason, for a payment or an expense. `action` is a server action. */
export function CancelButton({ id, title, label, text, action }: { id: string; title: string; label: string; text: string; action: (v: { id: string; reason: string }) => Promise<Result<{ id: string }>> }) {
  const tr = useTr();
  const [open, setOpen] = useState(false), [reason, setReason] = useState(''), router = useRouter(), toast = useToast();
  return (
    <>
      <Button size="sm" variant="ghost" aria-label={label} onClick={() => setOpen(true)}>{tr('Cancel')}</Button>
      {open && (
        <ActionDialog title={title} submitLabel={title} danger onClose={() => setOpen(false)} run={() => action({ id, reason })} onDone={() => { setOpen(false); toast({ tone: 'ok', message: 'Cancelled.' }); router.refresh(); }}>
          {(e) => <><p className="text-ink-2">{tr(text)}</p><ReasonField value={reason} onChange={setReason} error={e.reason} placeholder={tr('For example: typed twice')} /></>}
        </ActionDialog>
      )}
    </>
  );
}
