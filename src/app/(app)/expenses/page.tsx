import { DateInput } from '@/components/date-input';
import Form from 'next/form';
import { Banknote } from 'lucide-react';
import { Badge, Button, ButtonLink, EmptyState, Field, PageHeader, Pager, Panel, Select, Table, Td, Th } from '@/components/ui';
import { fmtDate, ymd } from '@/lib/dates';
import { rupees } from '@/lib/money';
import { cancelExpense } from '@/server/actions/expenses';
import { requirePermission } from '@/server/auth/current-user';
import { getDb } from '@/server/db';
import { EXPENSE_PAGE, expenseCategories, listExpenses } from '@/server/services/expenses';
import { bankChoices } from '@/server/services/payments';
import { shopTax } from '@/server/services/purchases';
import { CancelButton } from '../payments/_components/cancel-button';
import { MODES } from '../payments/_components/how-modes';
import { readParams, type SearchParams } from '../payments/_lib/params';
import { AddExpense } from './add-expense';
import { getTr, titled } from '@/i18n/server';

export const generateMetadata = titled('Expenses');

export default async function ExpensesPage({ searchParams }: { searchParams: SearchParams }) {
  const tr = await getTr();
  const user = await requirePermission('expense.manage'), db = await getDb(), q = await readParams(searchParams), categories = await expenseCategories(db, user.businessId);
  const f = { category: q.oneOf('category', categories), from: q.day('from'), to: q.day('to'), page: q.page };
  const [r, banks, shop] = await Promise.all([listExpenses(db, user.businessId, f), bankChoices(db, user.businessId), shopTax(db, user.businessId)]);
  return (
    <div className="mx-auto max-w-[1280px]">
      <PageHeader title={tr('Expenses')} actions={<AddExpense categories={categories} banks={banks} today={ymd()} gstShop={shop.gstRegistered} />} />
      <Form action="/expenses" className="mb-4 grid grid-cols-2 items-end gap-3 md:grid-cols-[repeat(3,minmax(0,200px))_auto]">
        <Field label={tr('Category')} htmlFor="category-f"><Select id="category-f" name="category" defaultValue={f.category ?? ''}><option value="">{tr('All categories')}</option>{categories.map((c) => <option key={c} value={c}>{tr(c)}</option>)}</Select></Field>
        <Field label={tr('From')} htmlFor="from"><DateInput id="from" name="from" defaultValue={f.from} /></Field>
        <Field label={tr('To')} htmlFor="to"><DateInput id="to" name="to" defaultValue={f.to} /></Field>
        <div className="flex gap-2"><Button type="submit">{tr('Show')}</Button><ButtonLink variant="ghost" href="/expenses">{tr('Clear')}</ButtonLink></div>
      </Form>
      <Panel>
        {r.rows.length === 0 ? <EmptyState icon={Banknote} title={tr('No expenses found')}>{tr('Rent, salary, electricity and other costs show here.')}</EmptyState> : (
          <Table label={tr('Expenses')} head={<><Th className="hidden md:table-cell">{tr('Date')}</Th><Th>{tr('Category')}</Th><Th className="hidden md:table-cell">{tr('Mode')}</Th><Th className="hidden md:table-cell">{tr('Note')}</Th><Th num className="hidden md:table-cell">{tr('GST claimed')}</Th><Th num>{tr('Paid')}</Th><Th className="relative"><span className="sr-only">{tr('Actions')}</span></Th></>}
            foot={<tr><Td>{tr('Total without cancelled')}</Td><Td colSpan={2} className="hidden md:table-cell" /><Td className="hidden md:table-cell" /><Td num className="hidden md:table-cell">{rupees(r.gst)}</Td><Td num>{rupees(r.amount + r.gst)}</Td><Td /></tr>}>
            {r.rows.map((e) => (
              <tr key={e.id} className={e.cancelled ? 'text-ink-2' : undefined}>
                <Td className="hidden whitespace-nowrap md:table-cell">{fmtDate(e.date)}</Td><Td><span className="font-medium">{tr(e.category)}</span><span className="block text-xs font-normal text-ink-2 md:hidden">{fmtDate(e.date)}, {tr(MODES[e.mode])}</span>{e.cancelled && <span className="block"><Badge tone="err">{tr('Cancelled')}</Badge> <span className="text-xs">{e.cancelReason}</span></span>}</Td>
                <Td className="hidden md:table-cell">{tr(MODES[e.mode])}</Td><Td className="hidden md:table-cell">{e.note}{e.gstin && <span className="block text-xs text-ink-2">{tr(`GSTIN ${e.gstin}`)}</span>}</Td>
                <Td num className="hidden md:table-cell">{e.gst ? rupees(e.gst) : '–'}</Td><Td num className={e.cancelled ? 'line-through' : undefined}>{rupees(e.amount + e.gst)}</Td>
                <Td className="text-right">{!e.cancelled && <CancelButton id={e.id} action={cancelExpense} title={tr('Cancel expense')} label={tr(`Cancel ${e.category} of ${rupees(e.amount + e.gst)}`)} text={`${e.category}, ${rupees(e.amount + e.gst)}, ${fmtDate(e.date)}. The money goes back to ${e.account}.`} />}</Td>
              </tr>
            ))}
          </Table>
        )}
        <Pager page={q.page} pageSize={EXPENSE_PAGE} total={r.count} path="/expenses" params={{ category: f.category, from: f.from, to: f.to }} />
      </Panel>
    </div>
  );
}
