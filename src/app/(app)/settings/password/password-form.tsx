'use client';
import type { FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Alert, Button, Field, Input, Panel } from '@/components/ui';
import { changeOwnPassword } from '@/server/actions/users';
import { text, useSave } from '../_components/use-save';
import { useTr } from '@/i18n/client';

export function PasswordForm() {
  const tr = useTr();
  const { run, busy, errors, message, field } = useSave(), router = useRouter();
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); const f = new FormData(e.currentTarget);
    run(() => changeOwnPassword({ current: text(f, 'current'), password: text(f, 'password'), confirm: text(f, 'confirm') }), 'Password changed. Other devices were signed out.', () => router.push('/dashboard'));
  };
  return <Panel><form onSubmit={submit} noValidate className="grid gap-4 p-4">
    {message && <Alert tone="err">{message}</Alert>}
    <Field label={tr('Current password')} htmlFor="current" error={errors.current}><Input {...field('current')} type="password" autoComplete="current-password" /></Field>
    <Field label={tr('New password')} htmlFor="password" error={errors.password} hint={tr('At least 8 characters')}><Input {...field('password')} type="password" autoComplete="new-password" /></Field>
    <Field label={tr('New password again')} htmlFor="confirm" error={errors.confirm}><Input {...field('confirm')} type="password" autoComplete="new-password" /></Field>
    <div><Button type="submit" variant="primary" disabled={busy}>{busy ? tr('Saving…') : tr('Change password')}</Button></div>
  </form></Panel>;
}
