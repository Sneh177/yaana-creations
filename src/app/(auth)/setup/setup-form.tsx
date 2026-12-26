'use client';
import { useActionState } from 'react';
import { Alert, Button, Field, Input } from '@/components/ui';
import type { FormState } from '../form-state';
import { setupAction } from './actions';
import { useTr } from '@/i18n/client';

export function SetupForm() {
  const tr = useTr();
  const [state, action, pending] = useActionState<FormState, FormData>(setupAction, {});
  const fe = state.fieldErrors ?? {};
  const v = state.values ?? {};
  const f = (name: string, label: string, props: React.ComponentProps<'input'> = {}, hint?: string) => (
    <Field label={label} htmlFor={name} error={fe[name]} hint={hint}>
      <Input id={name} name={name} required defaultValue={v[name]} aria-invalid={!!fe[name] || undefined}
        aria-describedby={fe[name] ? `${name}-error` : undefined} {...props} />
    </Field>
  );
  return (
    <form action={action} noValidate className="grid gap-4">
      {state.message && !Object.keys(fe).length && <Alert tone="err">{state.message}</Alert>}
      {f('token', 'Setup code', { type: 'password', autoComplete: 'off', autoFocus: true }, 'The SETUP_TOKEN value from the server settings')}
      {f('shopName', 'Shop name', { autoComplete: 'organization' })}
      {f('stateCode', 'GST state code', { inputMode: 'numeric', maxLength: 2, defaultValue: v.stateCode ?? '24' }, '2 digits, e.g. 24 for Gujarat')}
      {f('adminName', 'Your name', { autoComplete: 'name' })}
      {f('username', 'Admin username', { autoComplete: 'username' })}
      {f('password', 'Password', { type: 'password', autoComplete: 'new-password' }, 'At least 8 characters')}
      {f('confirm', 'Repeat password', { type: 'password', autoComplete: 'new-password' })}
      <Button type="submit" variant="primary" size="lg" disabled={pending}>{pending ? tr('Creating…') : tr('Create shop and Admin')}</Button>
    </form>
  );
}
