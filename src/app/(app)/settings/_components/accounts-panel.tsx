'use client';
import { useState, type FormEvent } from 'react';
import { Plus } from 'lucide-react';
import { Alert, Badge, Button, Field, Input, Panel, Table, Td, Th } from '@/components/ui';
import { ConfirmDialog, Dialog } from '@/components/ui/overlays';
import { rupees } from '@/lib/money';
import { saveAccount, setAccountActive, setOpeningBalance } from '@/server/actions/settings';
import type { AccountView } from '@/server/services/settings';
import { text, useSave } from './use-save';
import { useTr } from '@/i18n/client';

type Open = { kind: 'name' | 'opening' | 'off'; account?: AccountView };
export function AccountsPanel({ accounts }: { accounts: AccountView[] }) {
  const tr = useTr();
  const [open, setOpen] = useState<Open | null>(null), { run, busy, message } = useSave(), close = () => setOpen(null);
  const toggle = (a: AccountView, active: boolean) => run(() => setAccountActive({ id: a.id, active }), `${a.name} is switched ${active ? 'on' : 'off'}`);
  return <Panel title={tr('Cash and bank accounts')} action={<Button size="sm" onClick={() => setOpen({ kind: 'name' })}><Plus size={14} aria-hidden />{tr('Add bank account')}</Button>}>
    {message && <div className="p-3"><Alert tone="err">{message}</Alert></div>}
    <Table label={tr('Cash and bank accounts')} head={<><Th>{tr('Account')}</Th><Th num>{tr('Balance')}</Th><Th><span className="sr-only">{tr('Actions')}</span></Th></>}>
      {accounts.map((a) => <tr key={a.id}><Td><span className="font-medium">{a.name}</span> {!a.active && <Badge>{tr('Switched off')}</Badge>}</Td><Td num>{rupees(a.balance)}</Td>
        <Td><div className="flex flex-wrap justify-end gap-1.5">
          {!a.hasOpening && <Button size="sm" onClick={() => setOpen({ kind: 'opening', account: a })}>{tr('Opening balance')}</Button>}
          <Button size="sm" onClick={() => setOpen({ kind: 'name', account: a })}>{tr('Rename')}</Button>
          {a.code !== 'CASH' && <Button size="sm" disabled={busy} onClick={() => (a.active ? setOpen({ kind: 'off', account: a }) : toggle(a, true))}>{a.active ? tr('Switch off') : tr('Switch on')}</Button>}
        </div></Td></tr>)}
    </Table>
    {open && open.kind !== 'off' && <AccountDialog {...open} onClose={close} />}
    {open?.kind === 'off' && open.account && <ConfirmDialog open onClose={close} title={tr(`Switch off ${open.account.name}?`)} confirmLabel={tr('Switch off')} onConfirm={() => { close(); toggle(open.account!, false); }}>{tr('It can no longer be chosen for payments. Its history stays.')}{open.account.balance !== 0 && tr(` It still shows a balance of ${rupees(open.account.balance)}.`)}</ConfirmDialog>}
  </Panel>;
}
function AccountDialog({ kind, account, onClose }: Open & { onClose: () => void }) {
  const tr = useTr();
  const { run, busy, errors, message, field } = useSave(), opening = kind === 'opening';
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); const f = new FormData(e.currentTarget);
    if (opening) run(() => setOpeningBalance({ id: account!.id, amount: text(f, 'amount') }), 'Opening balance saved', onClose);
    else run(() => saveAccount({ id: account?.id, name: text(f, 'name') }), 'Saved', onClose);
  };
  return <Dialog open onClose={onClose} title={opening ? tr(`Opening balance of ${account!.name}`) : account ? tr('Rename account') : tr('Add bank account')}
    footer={<><Button onClick={onClose}>{tr('Cancel')}</Button><Button type="submit" form="account-form" variant="primary" disabled={busy}>{tr('Save')}</Button></>}>
    <form id="account-form" onSubmit={submit} noValidate className="grid gap-4">
      {message && <Alert tone="err">{message}</Alert>}
      {opening ? <Field label={tr('Money in this account today (₹)')} htmlFor="amount" error={errors.amount} hint={tr('You can set this only once. Please check the amount.')}><Input {...field('amount')} inputMode="decimal" autoFocus className="tnum text-right" /></Field>
        : <Field label={tr('Account name')} htmlFor="name" error={errors.name}><Input {...field('name')} defaultValue={account?.name} autoFocus placeholder={tr('e.g. HDFC current account')} /></Field>}
    </form>
  </Dialog>;
}
