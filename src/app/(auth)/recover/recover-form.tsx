'use client';
import { useActionState } from 'react';
import { Alert, Button, Field, Input } from '@/components/ui';
import type { FormState } from '../form-state';
import { recoverAction } from './actions';
import { useTr } from '@/i18n/client';

export function RecoverForm() {
  const tr = useTr();
  const [state, action, pending] = useActionState<FormState, FormData>(recoverAction, {});
  const fe = state.fieldErrors ?? {};
  const f = (name: string, label: string, props: React.ComponentProps<'input'> = {}, hint?: string) => (
    <Field label={label} htmlFor={name} error={fe[name]} hint={hint}>
      <Input id={name} name={name} required aria-invalid={!!fe[name] || undefined} aria-describedby={fe[name] ? `${name}-error` : undefined} {...props} />
    </Field>
  );
  return (
    <form action={action} noValidate className="grid gap-4">
      {state.message && !Object.keys(fe).length && <Alert tone="err">{state.message}</Alert>}
      {f('token', 'Recovery code', { type: 'password', autoComplete: 'off', autoFocus: true }, 'The ADMIN_RECOVERY_TOKEN value from the server settings')}
      {f('username', 'Admin username', { autoComplete: 'username', defaultValue: state.values?.username })}
      {f('password', 'New password', { type: 'password', autoComplete: 'new-password' }, 'At least 8 characters')}
      {f('confirm', 'Repeat new password', { type: 'password', autoComplete: 'new-password' })}
      <Button type="submit" variant="primary" size="lg" disabled={pending}>{pending ? tr('Saving…') : tr('Set new password')}</Button>
      <p className="text-center text-sm text-ink-2">{tr('This signs the Admin out everywhere. The code works once.')}</p>
    </form>
  );
}
