import { DateInput } from '@/components/date-input';
import { History } from 'lucide-react';
import { Button, EmptyState, Field, PageHeader, Pager, Panel, Select, Table, Td, Th } from '@/components/ui';
import { fmtDateTime, isYmd } from '@/lib/dates';
import { getDb } from '@/server/db';
import { requirePermission } from '@/server/auth/current-user';
import { AUDIT_PAGE, auditFilters, listAudit } from '@/server/services/audit-view';
import { getTr, titled } from '@/i18n/server';

export const generateMetadata = titled('History');
export default async function AuditPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const tr = await getTr();
  const me = await requirePermission('audit.view'), db = await getDb(), s = await searchParams, get = (k: string) => { const v = s[k]; return typeof v === 'string' ? v : ''; };
  const { users, types } = await auditFilters(db, me.businessId), day = (k: string) => (isYmd(get(k)) ? get(k) : undefined);
  const f = { from: day('from'), to: day('to'), userId: users.find((u) => u.id === get('userId'))?.id, type: types.find((t) => t.value === get('type'))?.value };
  const page = /^\d{1,6}$/.test(get('page')) ? Math.max(1, Number(get('page'))) : 1, list = await listAudit(db, me.businessId, { ...f, page });
  return <div className="mx-auto max-w-[1280px]"><PageHeader title={tr('History')} />
    <Panel>
      <form className="flex flex-wrap items-end gap-3 border-b border-line p-3">
        <Field label={tr('From')} htmlFor="from"><DateInput id="from" name="from" defaultValue={f.from} /></Field><Field label={tr('To')} htmlFor="to"><DateInput id="to" name="to" defaultValue={f.to} /></Field>
        <Field label={tr('Person')} htmlFor="userId"><Select id="userId" name="userId" defaultValue={f.userId ?? ''}><option value="">{tr('Everyone')}</option>{users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</Select></Field>
        <Field label={tr('Type')} htmlFor="type"><Select id="type" name="type" defaultValue={f.type ?? ''}><option value="">{tr('Everything')}</option>{types.map((t) => <option key={t.value} value={t.value}>{tr(t.label)}</option>)}</Select></Field>
        <Button type="submit" className="h-10">{tr('Show')}</Button>
      </form>
      {!list.rows.length ? <EmptyState icon={History} title={tr('Nothing found')}>{tr('Try other dates or filters.')}</EmptyState> : (
        <Table label={tr('History')} head={<><Th>{tr('When')}</Th><Th>{tr('What')}</Th><Th>{tr('Details')}</Th></>}>
          {list.rows.map((r) => <tr key={r.id} className="align-top"><Td className="text-sm md:whitespace-nowrap">{fmtDateTime(r.at)}<span className="block text-ink-2">{r.who}</span></Td><Td className="font-medium">{tr(r.what)}<span className="block text-sm font-normal text-ink-2">{tr(r.type)}</span></Td>
            <Td><ul className="grid gap-0.5 text-sm">{r.changes.map((c) => <li key={c.field} className="break-words"><span className="text-ink-2">{tr(c.field)}:</span> {c.before !== null && c.after !== null && c.before !== c.after ? <>{tr(c.before)} <span aria-label={tr('changed to')}>→</span> <span className="font-medium">{tr(c.after)}</span></> : c.after ?? c.before}</li>)}</ul></Td></tr>)}
        </Table>)}
      <Pager page={page} pageSize={AUDIT_PAGE} total={list.total} path="/audit" params={f} />
    </Panel></div>;
}
