// Customers and suppliers are the same three screens: list, one party, printable statement. Server components.
import { DateInput } from '@/components/date-input';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Download, MessageCircle, Printer, Users } from 'lucide-react';
import { Badge, Button, buttonClass, ButtonLink, EmptyState, Field, Input, PageHeader, Pager, Panel, Select, Stat, Table, Tabs, Td, Th } from '@/components/ui';
import { fmtDate, ymd } from '@/lib/dates';
import { STATES } from '@/lib/gst';
import { rupees } from '@/lib/money';
import { getDb } from '@/server/db';
import { requirePermission } from '@/server/auth/current-user';
import { balanceWords, getParty, listParties, PAGE_SIZE, partyDocs, partyStatement, rangeOf, type DocTab, type PartyKind, type PartyShow, type PartyView, type Statement } from '@/server/services/parties';
import { PartyActiveButton, PartyButton, PrintButton } from './party-actions';
import { getTr } from '@/i18n/server';

export type Search = Promise<Record<string, string | string[] | undefined>>;
export type Params = Promise<{ id: string }>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? '';
const pageOf = (v: string) => (/^\d{1,6}$/.test(v) ? Math.max(1, Number(v)) : 1);
const base = (k: PartyKind) => (k === 'CUSTOMER' ? '/customers' : '/suppliers');
const signedIn = (k: PartyKind) => requirePermission(k === 'CUSTOMER' ? 'customer.manage' : 'supplier.manage');

async function Balance({ kind, value }: { kind: PartyKind; value: number }) {
  const tr = await getTr();
  return value === 0 ? <span className="text-ink-2">{tr('Settled')}</span> : <><span className="font-semibold">{rupees(Math.abs(value))}</span><span className="block text-xs text-ink-2">{tr(balanceWords(kind, value))}</span></>;
}

export async function PartyListPage({ kind, searchParams }: { kind: PartyKind; searchParams: Search }) {
  const tr = await getTr();
  const user = await signedIn(kind), s = await searchParams, admin = user.role === 'ADMIN', customer = kind === 'CUSTOMER';
  const q = one(s.q).slice(0, 100), show = (['due', 'inactive'].includes(one(s.show)) ? one(s.show) : 'active') as PartyShow, page = pageOf(one(s.page));
  const list = await listParties(await getDb(), user.businessId, kind, { text: q, show, page });
  return (
    <div className="mx-auto max-w-[1280px]">
      <PageHeader title={customer ? tr('Customers') : tr('Suppliers')} actions={<PartyButton kind={kind} admin={admin} />} />
      <div className="mb-4 grid gap-3 sm:grid-cols-2">
        <Stat label={customer ? tr('Customers owe us') : tr('We owe suppliers')} value={rupees(list.owed)} href={`${base(kind)}?show=due`} />
        <Stat label={customer ? tr('Advance from customers') : tr('Advance with suppliers')} value={rupees(list.advance)} />
      </div>
      <Panel>
        <form className="flex flex-wrap gap-2 border-b border-line p-3">
          <Input type="search" name="q" defaultValue={q} aria-label={tr('Search')} placeholder={tr('Name, phone or GSTIN')} className="min-w-52 flex-1" />
          <Select name="show" defaultValue={show} aria-label={tr('Show')} className="max-w-44"><option value="active">{tr('Active')}</option><option value="due">{tr('With a balance')}</option><option value="inactive">{tr('Not active')}</option></Select>
          <Button type="submit" className="h-10">{tr('Search')}</Button>
        </form>
        {list.rows.length === 0 ? <EmptyState icon={Users} title={q || show !== 'active' ? tr('Nothing found') : tr(`No ${customer ? 'customers' : 'suppliers'} yet`)}>{q || show !== 'active' ? tr('Try another name or filter.') : tr('Add the first one with the button above.')}</EmptyState> : (
          <Table label={customer ? tr('Customers') : tr('Suppliers')} head={<><Th>{tr('Name')}</Th><Th className="hidden md:table-cell">{tr('Phone')}</Th><Th className="hidden md:table-cell">{tr('GSTIN')}</Th><Th num>{tr('Balance')}</Th></>}>
            {list.rows.map((p) => <tr key={p.id} className="hover:bg-surface-2">
              <Td><Link href={`${base(kind)}/${p.id}`} className="font-semibold text-brand-600 hover:underline">{p.name}</Link> {!p.active && <Badge>{tr('Not active')}</Badge>}<span className="tnum block text-sm text-ink-2 md:hidden">{p.phone}</span></Td>
              <Td className="tnum hidden md:table-cell">{p.phone || '—'}</Td><Td className="hidden md:table-cell">{p.gstin || '—'}</Td><Td num><Balance kind={kind} value={p.balance} /></Td>
            </tr>)}
          </Table>)}
        <Pager page={page} pageSize={PAGE_SIZE} total={list.total} path={base(kind)} params={{ q, show }} />
      </Panel>
    </div>
  );
}

/** Opens WhatsApp with a ready message; the person at the shop presses send. */
function whatsappLink(p: PartyView, shop: string) {
  const amount = rupees(Math.abs(p.balance)), on = `as on ${fmtDate(ymd())}`;
  const line = p.balance === 0 ? `your account with ${shop} is settled ${on}` : p.kind === 'CUSTOMER'
    ? p.balance > 0 ? `your balance due to ${shop} is ${amount} ${on}` : `you have an advance of ${amount} with ${shop} ${on}`
    : p.balance > 0 ? `${shop} has to pay you ${amount} ${on}` : `${shop} has an advance of ${amount} with you ${on}`;
  return `https://wa.me/91${p.phone}?text=${encodeURIComponent(`Hello ${p.name}, ${line}. Thank you.`)}`;
}

const TABS = ['statement', 'bills', 'returns', 'payments'] as const;
export async function PartyDetailPage({ kind, params, searchParams }: { kind: PartyKind; params: Params; searchParams: Search }) {
  const tr = await getTr();
  const user = await signedIn(kind), db = await getDb(), party = await getParty(db, user.businessId, kind, (await params).id);
  if (!party) notFound();
  const s = await searchParams, tab = TABS.find((t) => t === one(s.tab)) ?? 'statement', path = `${base(kind)}/${party.id}`, admin = user.role === 'ADMIN', customer = kind === 'CUSTOMER';
  const range = rangeOf(one(s.from), one(s.to)), query = new URLSearchParams(range).toString();
  const facts: [string, string | undefined][] = [['Phone', party.phone], ['GSTIN', party.gstin], ['State', STATES[party.stateCode]], ['Address', party.address], ['Status', party.active ? 'Active' : 'Not active']];
  if (customer) facts.push(['WhatsApp group invitation', party.groupInviteOk ? 'Agreed' : 'Not agreed']);
  return (
    <div className="mx-auto max-w-[1280px]">
      <PageHeader title={party.name} subtitle={<Link href={base(kind)} className="text-brand-600 hover:underline">{customer ? tr('Customers') : tr('Suppliers')}</Link>} actions={<>
        {party.phone && <a className={buttonClass()} href={whatsappLink(party, user.business.name)} target="_blank" rel="noreferrer"><MessageCircle size={16} aria-hidden />{tr('Send balance on WhatsApp')}</a>}
        <PartyButton kind={kind} party={party} admin={admin} />{admin && <PartyActiveButton party={party} />}
        {party.active && <ButtonLink variant="primary" href={`/payments/new?kind=${kind}&party=${party.id}`}>{customer ? tr('Receive money') : tr('Pay supplier')}</ButtonLink>}</>} />
      <div className="mb-4 grid gap-3 md:grid-cols-[260px_minmax(0,1fr)]">
        <Stat label={tr('Balance')} value={rupees(Math.abs(party.balance))} hint={tr(balanceWords(kind, party.balance))} />
        <dl className="grid gap-x-6 gap-y-2 rounded-lg border border-line bg-surface px-4 py-3.5 text-sm sm:grid-cols-3">
          {facts.map(([k, v]) => <div key={k}><dt className="text-ink-2">{tr(k)}</dt><dd className="font-medium break-words whitespace-pre-line">{v || '—'}</dd></div>)}
        </dl>
      </div>
      <Tabs current={`${path}?tab=${tab}`} items={TABS.map((t) => ({ href: `${path}?tab=${t}`, label: { statement: 'Statement', bills: customer ? 'Bills' : 'Purchases', returns: 'Returns', payments: 'Payments' }[t] }))} />
      <Panel>
        {tab === 'statement' ? <>
          <form className="flex flex-wrap items-end gap-3 border-b border-line p-3">
            <Field label={tr('From')} htmlFor="from"><DateInput id="from" name="from" defaultValue={range.from} /></Field>
            <Field label={tr('To')} htmlFor="to"><DateInput id="to" name="to" defaultValue={range.to} /></Field>
            <Button type="submit" className="h-10">{tr('Show')}</Button>
            <span className="flex gap-2 md:ml-auto"><ButtonLink className="h-10" href={`${path}/statement?${query}`}><Printer size={16} aria-hidden />{tr('Print')}</ButtonLink>
              <a className={buttonClass('secondary', 'md', 'h-10')} href={`${path}/excel?${query}`} download><Download size={16} aria-hidden />{tr('Excel')}</a></span>
          </form>
          <StatementTable s={await partyStatement(db, user.businessId, party, range.from, range.to)} />
        </> : <Docs kind={kind} party={party} businessId={user.businessId} tab={tab} page={pageOf(one(s.page))} path={path} />}
      </Panel>
    </div>
  );
}

async function Docs({ kind, party, businessId, tab, page, path }: { kind: PartyKind; party: PartyView; businessId: string; tab: DocTab; page: number; path: string }) {
  const tr = await getTr();
  const d = await partyDocs(await getDb(), businessId, party, tab, page), customer = kind === 'CUSTOMER';
  const href = (id: string) => (tab === 'payments' ? `/print/receipt/${id}` : tab === 'returns' ? `/print/${customer ? 'credit' : 'debit'}-note/${id}` : `/${customer ? 'invoices' : 'purchases'}/${id}`);
  if (!d.total) return <EmptyState icon={Users} title={tab === 'payments' ? tr('No payments yet') : tab === 'returns' ? tr('No returns yet') : customer ? tr('No bills yet') : tr('No purchases yet')} />;
  return <>
    <Table label={tab} head={<><Th>{tr('Date')}</Th><Th>{tab === 'payments' ? tr('Payment') : tr('Number')}</Th><Th className="hidden md:table-cell">{tr('Details')}</Th><Th num>{tr('Amount')}</Th>{tab === 'bills' && <Th num>{tr('Due')}</Th>}</>}>
      {d.rows.map((r) => <tr key={r.id}><Td className="whitespace-nowrap">{fmtDate(r.date)}</Td>
        <Td><Link href={href(r.id)} target={tab === 'bills' ? undefined : '_blank'} className="font-medium text-brand-600 hover:underline">{r.number}</Link> {r.cancelled && <Badge tone="err">{tr('Cancelled')}</Badge>}</Td>
        <Td className="hidden md:table-cell">{r.note}</Td><Td num>{rupees(r.total)}</Td>{tab === 'bills' && <Td num>{r.due ? rupees(r.due) : '—'}</Td>}</tr>)}
    </Table>
    <Pager page={page} pageSize={PAGE_SIZE} total={d.total} path={path} params={{ tab }} />
  </>;
}

async function StatementTable({ s }: { s: Statement }) {
  const tr = await getTr();
  return (
    <Table label={tr('Statement')} head={<><Th>{tr('Date')}</Th><Th>{tr('Details')}</Th><Th num>{tr('Added')}</Th><Th num>{tr('Paid or returned')}</Th><Th num>{tr('Balance')}</Th></>}
      foot={<tr><Td colSpan={2}>{tr(`Balance on ${fmtDate(s.to)}`)}</Td><Td num>{rupees(s.up)}</Td><Td num>{rupees(s.down)}</Td><Td num>{rupees(s.closing)}</Td></tr>}>
      <tr><Td className="whitespace-nowrap">{fmtDate(s.from)}</Td><Td>{tr('Balance before this date')}</Td><Td num /><Td num /><Td num>{rupees(s.opening)}</Td></tr>
      {s.rows.map((r, i) => <tr key={i}><Td className="whitespace-nowrap">{fmtDate(r.date)}</Td><Td>{tr(r.text)}</Td><Td num>{r.up ? rupees(r.up) : ''}</Td><Td num>{r.down ? rupees(r.down) : ''}</Td><Td num>{rupees(r.balance)}</Td></tr>)}
    </Table>
  );
}

export async function PartyStatementPage({ kind, params, searchParams }: { kind: PartyKind; params: Params; searchParams: Search }) {
  const tr = await getTr();
  const user = await signedIn(kind), db = await getDb(), party = await getParty(db, user.businessId, kind, (await params).id);
  if (!party) notFound();
  const s = await searchParams, range = rangeOf(one(s.from), one(s.to)), st = await partyStatement(db, user.businessId, party, range.from, range.to);
  return (
    <div className="mx-auto max-w-[900px]">
      <div className="mb-4 flex justify-end gap-2 print:hidden"><ButtonLink href={`${base(kind)}/${party.id}?${new URLSearchParams(range)}`}>{tr('Back')}</ButtonLink><PrintButton /></div>
      <div className="rounded-lg border border-line bg-surface print:border-0">
        <header className="flex flex-wrap justify-between gap-4 p-4">
          <div><p className="text-md font-semibold">{user.business.name}</p><p className="text-ink-2">{tr(`Statement, ${fmtDate(range.from)} to ${fmtDate(range.to)}`)}</p></div>
          <div className="sm:text-right"><p className="font-semibold">{party.name}</p><p className="text-sm text-ink-2">{[party.phone, party.gstin && `GSTIN ${party.gstin}`].filter(Boolean).join(' · ')}</p></div>
        </header>
        <StatementTable s={st} />
        <p className="p-4 font-semibold">{tr(balanceWords(kind, st.closing))}{st.closing !== 0 && `: ${rupees(Math.abs(st.closing))}`}</p>
      </div>
    </div>
  );
}
