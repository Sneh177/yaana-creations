'use client';
// Runs a Server Action from a form: busy state, errors beside the fields, a toast, and fresh data afterwards.
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useToast } from '@/components/ui/overlays';
import type { Result } from '@/server/errors';

export function useSave() {
  const toast = useToast(), router = useRouter();
  const [busy, setBusy] = useState(false), [errors, setErrors] = useState<Record<string, string>>({}), [message, setMessage] = useState('');
  async function run<T>(action: () => Promise<Result<T>>, done: string, then?: (data: T) => void) {
    if (busy) return;
    setBusy(true); setErrors({}); setMessage('');
    try {
      const r = await action();
      if (r.ok) { toast({ tone: 'ok', message: done }); then?.(r.data); router.refresh(); return; }
      setErrors(r.fieldErrors ?? {}); setMessage(r.message);
      const first = Object.keys(r.fieldErrors ?? {})[0];
      if (first) setTimeout(() => document.getElementById(first)?.focus());
    } catch { setMessage('Could not reach the server. Check the connection and try again.'); } finally { setBusy(false); }
  }
  /** Props that connect an input to its error. The input's id is the field name. */
  const field = (name: string) => ({ id: name, name, 'aria-invalid': !!errors[name], 'aria-describedby': errors[name] ? `${name}-error` : undefined });
  return { run, busy, errors, message, field };
}
export const text = (f: FormData, name: string) => String(f.get(name) ?? '');
