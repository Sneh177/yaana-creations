'use client';
import { useActionState, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { Alert, Button, Field, Input } from '@/components/ui';
import { loginAction, type LoginState } from './actions';
import { useTr } from '@/i18n/client';

export function LoginForm({ next }: { next?: string }) {
  const tr = useTr();
  const [state, action, pending] = useActionState<LoginState, FormData>(loginAction, {});
  const [show, setShow] = useState(false);
  const fe = state.fieldErrors ?? {};
  return (
    <form action={action} noValidate className="grid gap-4">
      {state.message && <Alert tone="err">{state.message}</Alert>}
      <input type="hidden" name="next" value={next ?? ''} />
      <Field label={tr('Username or email')} htmlFor="identifier" error={fe.identifier}>
        <Input id="identifier" name="identifier" autoComplete="username" autoFocus required defaultValue={state.identifier}
          aria-invalid={!!fe.identifier || undefined} aria-describedby={fe.identifier ? 'identifier-error' : undefined} />
      </Field>
      <Field label={tr('Password')} htmlFor="password" error={fe.password}>
        <div className="relative">
          <Input id="password" name="password" type={show ? 'text' : 'password'} autoComplete="current-password" required className="pr-11"
            aria-invalid={!!fe.password || undefined} aria-describedby={fe.password ? 'password-error' : undefined} />
          <button type="button" onClick={() => setShow((s) => !s)} aria-label={show ? tr('Hide password') : tr('Show password')}
            className="absolute top-1/2 right-0 grid size-10 -translate-y-1/2 md:right-1 md:size-8 place-items-center rounded-md text-ink-2 hover:bg-surface-2">
            {show ? <EyeOff size={18} /> : <Eye size={18} />}
          </button>
        </div>
      </Field>
      <Button type="submit" variant="primary" size="lg" disabled={pending}>{pending ? tr('Signing in…') : tr('Sign in')}</Button>
      <p className="text-center text-sm text-ink-2">{tr('Forgot your password? Staff: ask your shop Admin. Admin: use the Admin recovery steps in the setup guide.')}</p>
    </form>
  );
}
