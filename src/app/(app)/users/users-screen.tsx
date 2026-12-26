'use client';
import { useState, type FormEvent } from 'react';
import { Plus } from 'lucide-react';
import { Alert, Badge, Button, ButtonLink, Field, Input, PageHeader, Panel, Table, Td, Th } from '@/components/ui';
import { ConfirmDialog, Dialog } from '@/components/ui/overlays';
import { fmtDateTime } from '@/lib/dates';
import { addStaff, resetPassword, setUserActive } from '@/server/actions/users';
import type { UserView } from '@/server/services/users';
import { text, useSave } from '../settings/_components/use-save';
import { useTr } from '@/i18n/client';

type Open = { kind: 'add' } | { kind: 'reset' | 'off'; user: UserView };
export function UsersScreen({ users, me }: { users: UserView[]; me: string }) {
  const tr = useTr();
  const [open, setOpen] = useState<Open | null>(null), { run, busy, message } = useSave(), close = () => setOpen(null);
  const toggle = (u: UserView, active: boolean) => run(() => setUserActive({ id: u.id, active }), `${u.name} is switched ${active ? 'on' : 'off'}`);
  return <div className="mx-auto max-w-[1100px]">
    <PageHeader title={tr('Users')} actions={<><ButtonLink href="/settings/password">{tr('Change my password')}</ButtonLink><Button variant="primary" onClick={() => setOpen({ kind: 'add' })}><Plus size={16} aria-hidden />{tr('Add Billing Staff')}</Button></>} />
    {message && <div className="mb-4"><Alert tone="err">{message}</Alert></div>}
    <Panel><Table label={tr('Users')} head={<><Th>{tr('Name')}</Th><Th className="hidden md:table-cell">{tr('Role')}</Th><Th className="hidden md:table-cell">{tr('Last used')}</Th><Th><span className="sr-only">{tr('Actions')}</span></Th></>}>
      {users.map((u) => <tr key={u.id}>
        <Td><span className="font-medium">{u.name}</span> {u.id === me && <span className="text-ink-2">{tr('(you)')}</span>} {!u.active && <Badge>{tr('Switched off')}</Badge>} {u.active && u.mustChangePw && <Badge tone="info">{tr('Must choose a password')}</Badge>}
          <span className="block text-sm text-ink-2">{u.username}<span className="md:hidden"> · {u.role === 'ADMIN' ? tr('Admin') : tr('Billing Staff')}</span></span></Td>
        <Td className="hidden md:table-cell">{u.role === 'ADMIN' ? tr('Admin') : tr('Billing Staff')}</Td><Td className="hidden md:table-cell">{u.lastSeen ? fmtDateTime(u.lastSeen) : tr('Not signed in')}</Td>
        <Td>{u.id !== me && <div className="flex flex-wrap justify-end gap-1.5"><Button size="sm" onClick={() => setOpen({ kind: 'reset', user: u })}>{tr('Reset password')}</Button>
          <Button size="sm" disabled={busy} onClick={() => (u.active ? setOpen({ kind: 'off', user: u }) : toggle(u, true))}>{u.active ? tr('Switch off') : tr('Switch on')}</Button></div>}</Td>
      </tr>)}
    </Table></Panel>
    {open && open.kind !== 'off' && <UserDialog user={open.kind === 'reset' ? open.user : undefined} onClose={close} />}
    {open?.kind === 'off' && <ConfirmDialog open danger onClose={close} title={tr(`Switch off ${open.user.name}?`)} confirmLabel={tr('Switch off')} onConfirm={() => { close(); toggle(open.user, false); }}>{tr('They are signed out everywhere at once and cannot sign in. Their bills and history stay.')}</ConfirmDialog>}
  </div>;
}
function UserDialog({ user, onClose }: { user?: UserView; onClose: () => void }) {
  const tr = useTr();
  const { run, busy, errors, message, field } = useSave();
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); const f = new FormData(e.currentTarget), password = text(f, 'password');
    if (user) run(() => resetPassword({ id: user.id, password }), `New password set for ${user.name}`, onClose);
    else run(() => addStaff({ name: text(f, 'name'), username: text(f, 'username'), email: text(f, 'email').trim(), password }), 'User added', onClose);
  };
  return <Dialog open onClose={onClose} title={user ? tr(`Reset password of ${user.name}`) : tr('Add Billing Staff')} footer={<><Button onClick={onClose}>{tr('Cancel')}</Button><Button type="submit" form="user-form" variant="primary" disabled={busy}>{tr('Save')}</Button></>}>
    <form id="user-form" onSubmit={submit} noValidate className="grid gap-4">
      {message && <Alert tone="err">{message}</Alert>}
      {!user && <><Field label={tr('Name')} htmlFor="name" error={errors.name}><Input {...field('name')} autoFocus autoComplete="off" /></Field>
        <Field label={tr('Username')} htmlFor="username" error={errors.username} hint={tr('For signing in')}><Input {...field('username')} autoComplete="off" autoCapitalize="none" /></Field>
        <Field label={tr('Email')} optional htmlFor="email" error={errors.email}><Input {...field('email')} type="email" autoComplete="off" /></Field></>}
      <Field label={user ? tr('New password') : tr('First password')} htmlFor="password" error={errors.password} hint={tr(`At least 8 characters. They choose their own at the next sign-in.${user ? ' They are signed out everywhere now.' : ''}`)}><Input {...field('password')} autoFocus={!!user} type="password" autoComplete="new-password" /></Field>
    </form>
  </Dialog>;
}
