'use client';
// Toasts and dialogs. Native <dialog> gives focus trapping, Esc and an accessible modal for free.
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { CircleCheck, CircleExclamationPoint, Info, X } from 'lucide-react';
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
              <div className="flex-1">{t.message}</div>
              {t.action && <button className="font-semibold text-brand-300 hover:underline" onClick={t.action.onClick}>{t.action.label}</button>}
            </div>
          );
        })}
      </div>
    </ToastCtx.Provider>
  );
}

// ── Dialog ─────────────────────────────────────────────────────
export function Dialog({ open, onClose, title, children, footer, size = 'md' }: { open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode; size?: 'md' | 'lg' }) {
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
        <button onClick={onClose} aria-label="Close" className="grid size-8 place-items-center rounded-md text-ink-2 hover:bg-surface-2"><X size={18} /></button>
      </header>
      <div className="px-5 py-4">{children}</div>
      {footer && <footer className="flex justify-end gap-2 border-t border-line px-5 py-3">{footer}</footer>}
    </dialog>
  );
}

/** Confirmation for critical actions: names the item and the consequence (UI_UX_GUIDELINES §9). */
export function ConfirmDialog({ open, onClose, onConfirm, title, children, confirmLabel, danger }: { open: boolean; onClose: () => void; onConfirm: () => void; title: string; children: ReactNode; confirmLabel: string; danger?: boolean }) {
  return (
    <Dialog open={open} onClose={onClose} title={title}
      footer={<><Button onClick={onClose}>Keep it</Button><Button variant={danger ? 'danger' : 'primary'} onClick={onConfirm}>{confirmLabel}</Button></>}>
      <div className="text-ink-2">{children}</div>
    </Dialog>
  );
}
