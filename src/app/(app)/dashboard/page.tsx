import Link from 'next/link';
import { Alert, ButtonLink, Kbd, PageHeader, Panel, Stat, Table, Td, Th } from '@/components/ui';
import { ColumnChart } from '@/components/charts';
import { ymd } from '@/lib/dates';
import { qty, rupees } from '@/lib/money';
import { requirePermission, type getCurrentUser } from '@/server/auth/current-user';
import { can } from '@/server/auth/permissions';
import { getDb, type Db } from '@/server/db';
import { adminDashboard, staffDashboard } from '@/server/services/dashboard';
import { readBackupWarning } from '@/server/services/backup-status';
import { incomplete, missingWarnings } from '@/server/services/reports';
import { dayPoint, TopProducts } from '../reports/_components/chart-parts';
import { getLang, getTr, titled } from '@/i18n/server';

export const generateMetadata = titled('Dashboard');
type User = NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>;
const link = 'text-sm font-medium text-brand-600 hover:underline max-sm:inline-flex max-sm:min-h-10 max-sm:items-center';
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export default async function DashboardPage() {
  const tr = await getTr();
  const user = await requirePermission('report.ownSales'), db = await getDb();
  const today = new Intl.DateTimeFormat((await getLang()) === 'gu' ? 'gu-IN-u-nu-latn' : 'en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' }).format(new Date());
  return (
    <div className="mx-auto max-w-[1280px]">
      <PageHeader subtitle={today} title={tr(`Welcome, ${user.name.split(' ')[0]}`)} actions={<ButtonLink href="/pos" variant="primary">{tr('New bill')} <Kbd>F1</Kbd></ButtonLink>} />
      {can(user, 'dashboard.full') ? <Admin db={db} user={user} /> : <Staff db={db} user={user} />}
    </div>
  );
}

/** Today's money, then two charts of the last 30 days: nothing else (owner, D-039). Other periods are under Reports. */
async function Admin({ db, user }: { db: Db; user: User }) {
  const tr = await getTr();
  const today = ymd(), range = { from: today, to: today }, d = await adminDashboard(db, user, range), backup = await readBackupWarning();
  const p = d.profit, part = incomplete(p), q = `?range=custom&from=${range.from}&to=${range.to}`;
  return (
    <>
      {backup && <div className="mb-4"><Alert tone="warn">{backup}</Alert></div>}
      {(part || !d.agrees) && <div className="mb-4 grid gap-2">
        {missingWarnings(p.missing).map((w) => <Alert key={w} tone="warn">{tr(w)} <Link href="/products?show=nocost" className="font-medium underline">{tr('Show products without a cost')}</Link></Alert>)}
        {!d.agrees && <Alert tone="warn">{tr('These figures do not match the account entries. Please tell your support person before using them.')}</Alert>}
      </div>}
      <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label={tr('Sales')} value={rupees(d.sales.total)} hint={tr(`${plural(d.sales.bills, 'bill')}, with GST${d.sales.back ? `, after ${rupees(-d.sales.back)} returns` : ''}`)} href={`/reports/sales${q}`} />
        <Stat label={part ? tr('Net profit, incomplete') : tr('Net profit')} value={rupees(p.netProfit)} tone={p.netProfit < 0 ? 'err' : undefined} hint={part ? tr('Not final: some sales have no cost') : tr('After expenses, without GST')} href={`/reports/profit-loss${q}`} />
        <Stat label={tr('Customers owe you')} value={rupees(d.customers.due)} hint={tr(plural(d.customers.parties, 'customer'))} href="/reports/outstanding" />
        <Stat label={tr('You owe suppliers')} value={rupees(d.suppliers.due)} hint={tr(plural(d.suppliers.parties, 'supplier'))} href="/reports/outstanding" />
        <Stat label={tr('Purchases')} value={rupees(d.purchases)} hint={tr('With GST, after returns')} href={`/reports/purchases${q}`} />
        <Stat label={tr('Expenses')} value={rupees(p.expenseTotal)} href={`/reports/expenses${q}`} />
        {d.accounts.map((a) => <Stat key={a.id} label={a.code === 'CASH' ? tr('Cash in hand') : tr(a.name)} value={rupees(a.balance)} tone={a.balance < 0 ? 'err' : undefined} hint={tr('Now')} href={a.code === 'CASH' ? '/reports/day-summary' : undefined} />)}
      </div>
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-5">
        <Panel title={tr('Sales, last 30 days')} className="lg:col-span-3"><ColumnChart label={tr('Sales, last 30 days')} empty={tr('No sales in the last 30 days.')} points={d.days.map((x) => dayPoint(x.day, x.total))} /></Panel>
        <Panel title={tr('Best-selling products, last 30 days')} className="lg:col-span-2"><TopProducts rows={d.top} empty={tr('No sales in the last 30 days.')} /></Panel>
      </div>
    </>
  );
}

/** Billing Staff: own sales today and low stock only. */
async function Staff({ db, user }: { db: Db; user: User }) {
  const tr = await getTr();
  const d = await staffDashboard(db, user);
  return (
    <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2">
      <Stat label={tr('Your sales today')} value={rupees(d.sales.total)} href="/reports/my-sales" hint={tr(`${plural(d.sales.bills, 'bill')}${d.sales.back ? `, after ${rupees(-d.sales.back)} returns` : ''}`)} />
      <LowStock low={d.low} href="/stock" />
    </div>
  );
}

async function LowStock({ low, href }: { low: Awaited<ReturnType<typeof staffDashboard>>['low']; href: string }) {
  const tr = await getTr();
  return (
    <Panel title={tr('Low stock')} action={low.count > 0 && <Link href={href} className={link}>{tr(`All ${low.count}`)}</Link>}>
      {low.rows.length ? <Table label={tr('Low stock')} head={<><Th>{tr('Product')}</Th><Th num>{tr('Left')}</Th><Th num>{tr('Alert at')}</Th></>}>
        {low.rows.map((p) => <tr key={p.id}><Td>{p.name}</Td><Td num className={p.qty <= 0 ? 'font-semibold text-err' : 'font-semibold'}>{qty(p.qty)} {tr(p.unit)}</Td><Td num>{qty(p.low)}</Td></tr>)}
      </Table> : <p className="px-4 py-10 text-center text-ink-2">{tr('Nothing is running low.')}</p>}
    </Panel>
  );
}
