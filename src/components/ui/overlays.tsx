'use client';
// Toasts and dialogs. Native <dialog> gives focus trapping, Esc and an accessible modal for free.
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { CircleCheck, CircleExclamationPoint, Info, X } from 'lucide-react';
import { T, useTr } from '@/i18n/client';
import { Button, cn } from './index';

// ── Toast ──────────────────────────────────────────────────────
type ToastTone = 'ok' | 'err' | 'info';
interface ToastItem { id: number; tone: ToastTone; message: ReactNode; action?: { label: string; onClick: () => void } }
const ToastCtx = createContext<(t: Omit<ToastItem, 'id'>) => void>(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const push = useCallback((t: Omit<ToastItem, 'id'>) => {
    const id = Date.now() + Math.random();
    setItems((s) => [...s.slice(-3), { ...t, id }]);
    setTimeout(() => setItems((s) => s.filter((x) => x.id !== id)), t.tone === 'err' ? 7000 : 4000);
  }, []);
  const Icon = { ok: CircleCheck, err: CircleExclamationPoint, info: Info };
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed right-4 bottom-4 z-50 grid w-[min(380px,calc(100vw-2rem))] gap-2">
        {items.map((t) => {
          const I = Icon[t.tone];
          return (
            <div key={t.id} role={t.tone === 'err' ? 'alert' : 'status'} className="pointer-events-auto flex items-start gap-2.5 rounded-lg bg-ink px-3.5 py-3 text-sm text-white shadow-pop">
              <I size={16} className={cn('mt-0.5 shrink-0', t.tone === 'ok' && 'text-[#7FD3A0]', t.tone === 'err' && 'text-[#F5A39B]')} aria-hidden />
              <div className="flex-1"><T>{t.message}</T></div>
              {t.action && <button className="font-semibold text-brand-300 hover:underline" onClick={t.action.onClick}><T>{t.action.label}</T></button>}
            </div>
          );
        })}
      </div>
    </ToastCtx.Provider>
  );
}

// ── Dialog ─────────────────────────────────────────────────────
export function Dialog({ open, onClose, title, children, footer, size = 'md' }: { open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode; size?: 'md' | 'lg' }) {
  const tr = useTr();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current; if (!d) return;
    if (open && !d.open) d.showModal(); else if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} onClose={onClose} onCancel={(e) => { e.preventDefault(); onClose(); }}
      className={cn('m-auto w-[calc(100vw-2rem)] rounded-lg border border-line bg-surface p-0 text-ink shadow-pop backdrop:bg-[rgba(36,28,20,.45)]', size === 'md' ? 'max-w-md' : 'max-w-2xl')}>
      <header className="flex items-center justify-between border-b border-line px-5 py-3.5">
        <h2 className="text-md font-semibold">{title}</h2>
        <button onClick={onClose} aria-label={tr('Close')} className="grid size-10 place-items-center rounded-md text-ink-2 hover:bg-surface-2"><X size={18} /></button>
      </header>
      <div className="px-5 py-4">{children}</div>
      {footer && <footer className="flex flex-wrap justify-end gap-2 border-t border-line px-5 py-3">{footer}</footer>}
    </dialog>
  );
}

/** Confirmation for critical actions: names the item and the consequence (UI_UX_GUIDELINES §9). */
export function ConfirmDialog({ open, onClose, onConfirm, title, children, confirmLabel, danger }: { open: boolean; onClose: () => void; onConfirm: () => void; title: string; children: ReactNode; confirmLabel: string; danger?: boolean }) {
  return (
    <Dialog open={open} onClose={onClose} title={title}
      footer={<><Button onClick={onClose}><T>Keep it</T></Button><Button variant={danger ? 'danger' : 'primary'} onClick={onConfirm}>{confirmLabel}</Button></>}>
      <div className="text-ink-2">{children}</div>
    </Dialog>
  );
}

// ── Drawer ─────────────────────────────────────────────────────
/** Side drawer for create and edit. Native <dialog>: keeps focus inside, and Esc asks to close. */
export function Drawer({ title, onClose, children, footer }: { title: string; onClose: () => void; children: ReactNode; footer: ReactNode }) {
  const tr = useTr();
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current; if (!d) return;
    d.showModal();
    d.querySelector<HTMLElement>('input')?.focus(); // showModal would pick the Close button, where a scanner's Enter closes the drawer
    return () => d.close();
  }, []);
  return (
    <dialog ref={ref} aria-label={title} onCancel={(e) => { e.preventDefault(); onClose(); }}
      // Chrome closes a dialog on a second Esc even when cancel is prevented: handle Esc first, and reopen if it still happens.
      onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); onClose(); } }}
      onClose={(e) => { if (!e.currentTarget.open) { e.currentTarget.showModal(); onClose(); } }}
      className="m-0 ml-auto h-dvh max-h-none w-full max-w-[520px] bg-surface p-0 text-ink shadow-pop backdrop:bg-[rgba(36,28,20,.45)]">
      <div className="flex h-full flex-col">
        <header className="flex items-center justify-between border-b border-line px-5 py-3">
          <h2 className="text-md font-semibold">{title}</h2>
          <button type="button" onClick={onClose} aria-label={tr('Close')} className="grid size-10 place-items-center rounded-md text-ink-2 hover:bg-surface-2"><X size={18} aria-hidden /></button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
        <footer className="border-t border-line px-5 py-3">{footer}</footer>
      </div>
    </dialog>
  );
}
