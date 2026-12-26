// Profit in plain words (owner, 2026-12-26). The accountant's table stays under "See all details". The lines always add up to the last one.
import Link from 'next/link';
import { cn } from '@/components/ui';
import { rupees } from '@/lib/money';
import { incomplete, type ProfitLoss } from '@/server/services/reports';
import { getTr } from '@/i18n/server';

export async function SimpleProfit({ p }: { p: ProfitLoss }) {
  const tr = await getTr(), part = incomplete(p), lost = p.netProfit < 0;
  const row = (label: string, hint: string, amount: number, strong = false) => (
    <div className={cn('flex items-center justify-between gap-4 border-b border-line px-4 py-3 sm:px-5', strong && 'bg-surface-2')}>
      <dt><span className={cn('block', strong ? 'font-semibold' : 'font-medium')}>{tr(label)}</span><span className="block text-sm text-ink-2">{tr(hint)}</span></dt>
      <dd className={cn('tnum text-lg whitespace-nowrap', strong && 'font-semibold')}>{rupees(amount)}</dd>
    </div>
  );
  return (
    <section aria-label={tr('How much you earned')} className="max-w-2xl overflow-hidden rounded-lg border border-line bg-surface">
      <dl>
        {row('You sold', p.returns ? 'After returns, without GST' : 'Without GST', p.netSales)}
        {row('These items cost you', part ? 'Some items have no purchase price, so this is too low' : 'What you paid to buy them', 0 - p.cogs)}
        {p.stockLoss !== 0 && row(p.stockLoss > 0 ? 'Stock lost or damaged' : 'Extra stock found', 'And small corrections in cost', 0 - p.stockLoss)}
        {row(p.grossProfit < 0 ? 'You lost on selling' : 'Left from selling', 'Before rent, salary and other expenses', p.grossProfit, true)}
        {row('Your expenses', 'Rent, electricity, salary and others', 0 - p.expenseTotal)}
        {p.roundOff !== 0 && row('Rounding of bills', 'A few paise on each bill', p.roundOff)}
        <div className={cn('flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-4 sm:px-5', lost ? 'bg-err-bg text-err' : 'bg-ok-bg text-ok')}>
          <dt className="text-lg font-semibold">{tr(lost ? 'You lost' : 'You earned')}{part && <span className="block text-sm font-medium">{tr('Not final: some sales have no cost')}</span>}</dt>
          <dd className="tnum text-pay font-semibold whitespace-nowrap">{rupees(Math.abs(p.netProfit))}</dd>
        </div>
      </dl>
      {p.expenseTotal === 0 && <p className="border-t border-line px-4 py-3 text-sm text-ink-2 sm:px-5">{tr('No expenses are entered for these days. Add rent and salary to see your real profit.')} <Link href="/expenses" className="font-medium text-brand-600 hover:underline">{tr('Add expense')}</Link></p>}
    </section>
  );
}
