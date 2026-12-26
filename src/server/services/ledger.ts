// Double-entry posting behind the scenes (TECHNICAL_ARCHITECTURE §8). One balanced journal per document, at most one reversal
// (database-unique). Party balance = its AR/AP entries; cash and bank balance = entries on that account.
import { randomUUID } from 'node:crypto';
import type { AccountType, JournalSource } from '@/generated/prisma/enums';
import type { Db, Tx } from '@/server/db';
import { AppError } from '@/server/errors';
import { dbMoney, paiseOf } from '@/lib/money';

const SYSTEM: Record<string, [name: string, type: AccountType, isMoney?: boolean]> = {
  CASH: ['Cash', 'ASSET', true], BANK_1: ['Bank', 'ASSET', true],
  AR: ['Customers owe', 'ASSET'], AP: ['Owed to suppliers', 'LIABILITY'], INVENTORY: ['Stock', 'ASSET'],
  SALES: ['Sales', 'INCOME'], SALES_RETURN: ['Sales returns', 'INCOME'], COGS: ['Cost of goods sold', 'EXPENSE'],
  STOCK_ADJ: ['Stock loss and cost differences', 'EXPENSE'], EXPENSES: ['Expenses', 'EXPENSE'], ROUND_OFF: ['Round off', 'INCOME'],
  GST_OUT_CGST: ['CGST on sales', 'LIABILITY'], GST_OUT_SGST: ['SGST on sales', 'LIABILITY'], GST_OUT_IGST: ['IGST on sales', 'LIABILITY'],
  GST_IN_CGST: ['CGST on purchases', 'ASSET'], GST_IN_SGST: ['SGST on purchases', 'ASSET'], GST_IN_IGST: ['IGST on purchases', 'ASSET'],
  OPENING_EQUITY: ['Opening balances', 'EQUITY'],
};
export type AccountCode = 'CASH' | 'BANK_1' | 'AR' | 'AP' | 'INVENTORY' | 'SALES' | 'SALES_RETURN' | 'COGS' | 'STOCK_ADJ' | 'EXPENSES' | 'ROUND_OFF'
  | 'GST_OUT_CGST' | 'GST_OUT_SGST' | 'GST_OUT_IGST' | 'GST_IN_CGST' | 'GST_IN_SGST' | 'GST_IN_IGST' | 'OPENING_EQUITY';

/** Creates the system accounts of a shop when missing (safe to call any time, also in parallel). */
export async function ensureAccounts(tx: Pick<Tx, 'account'>, businessId: string) {
  await tx.account.createMany({ skipDuplicates: true, data: Object.entries(SYSTEM).map(([code, [name, type, isMoney]]) => ({ businessId, code, name, type, isMoney: !!isMoney })) });
}
async function accountIds(tx: Tx, businessId: string) {
  const load = async () => new Map((await tx.account.findMany({ where: { businessId }, select: { id: true, code: true } })).map((a) => [a.code, a.id]));
  const m = await load();
  if (Object.keys(SYSTEM).every((c) => m.has(c))) return m;
  await ensureAccounts(tx, businessId);
  return load();
}

/** amount: whole paise, + = debit, − = credit. Use `account` for a system account or `accountId` for a chosen cash/bank account. */
export interface Posting { account?: AccountCode; accountId?: string; partyId?: string | null; amount: number }
export interface JournalInput { businessId: string; date: Date; source: JournalSource; sourceId: string; memo?: string; entries: Posting[] }

export async function postJournal(tx: Tx, j: JournalInput) {
  const entries = j.entries.filter((e) => e.amount !== 0);
  if (!entries.length) return;
  const off = entries.reduce((a, e) => a + e.amount, 0);
  if (off !== 0) throw new Error(`journal ${j.source} does not balance (off by ${off} paise)`);
  const ids = await accountIds(tx, j.businessId);
  const journalId = randomUUID(); // two plain inserts: a nested create reads the journal back with a third statement
  await tx.journal.create({ data: { id: journalId, businessId: j.businessId, date: j.date, source: j.source, sourceId: j.sourceId, memo: j.memo ?? null } });
  await tx.ledgerEntry.createMany({ data: entries.map((e) => ({
    journalId, accountId: e.accountId ?? ids.get(e.account!)!, partyId: e.partyId ?? null, debit: dbMoney(Math.max(0, e.amount)), credit: dbMoney(Math.max(0, -e.amount)),
  })) });
}

/** Posts the exact opposite of a document's journal. Dated on the ORIGINAL date unless `date` is given: a cancelled bill disappears
 *  from the month it was in (S6, T21). `extra` adds entries that belong to the cancellation (stock cost differences). */
export async function reverseJournal(tx: Tx, businessId: string, source: JournalSource, sourceId: string, o: { date?: Date; extra?: Posting[] } = {}) {
  const orig = await tx.journal.findFirst({ where: { businessId, source, sourceId, isReversal: false }, include: { entries: true } });
  const extra = (o.extra ?? []).filter((e) => e.amount !== 0);
  if (!orig && !extra.length) return;
  if (extra.reduce((a, e) => a + e.amount, 0) !== 0) throw new Error('reversal extra entries do not balance');
  const ids = await accountIds(tx, businessId);
  await tx.journal.create({ data: {
    businessId, date: o.date ?? orig!.date, source, sourceId, isReversal: true, memo: 'Cancelled',
    entries: { create: [
      ...(orig?.entries ?? []).map((e) => ({ accountId: e.accountId, partyId: e.partyId, debit: e.credit, credit: e.debit })),
      ...extra.map((e) => ({ accountId: e.accountId ?? ids.get(e.account!)!, partyId: e.partyId ?? null, debit: dbMoney(Math.max(0, e.amount)), credit: dbMoney(Math.max(0, -e.amount)) })),
    ] },
  } });
}

/** Balances in paise. Customer: + they owe us. Supplier: + we owe them. Missing parties = 0. */
export async function partyBalances(db: Db | Tx, businessId: string, kind: 'CUSTOMER' | 'SUPPLIER', partyIds?: string[]) {
  const rows = await db.ledgerEntry.groupBy({
    by: ['partyId'], _sum: { debit: true, credit: true },
    where: { partyId: partyIds ? { in: partyIds } : { not: null }, party: { businessId, kind }, account: { code: kind === 'CUSTOMER' ? 'AR' : 'AP' } },
  });
  return new Map(rows.map((r) => { const net = paiseOf(r._sum.debit) - paiseOf(r._sum.credit); return [r.partyId!, kind === 'CUSTOMER' ? net : 0 - net]; }));
}

export interface MoneyAccount { id: string; code: string; name: string; active: boolean; balance: number }
/** Cash and bank accounts with balances (PAY-04, DSH-03). */
export async function moneyAccounts(db: Db, businessId: string): Promise<MoneyAccount[]> {
  await ensureAccounts(db, businessId);
  const accounts = await db.account.findMany({ where: { businessId, isMoney: true }, orderBy: { code: 'asc' } });
  const sums = await db.ledgerEntry.groupBy({ by: ['accountId'], where: { accountId: { in: accounts.map((a) => a.id) } }, _sum: { debit: true, credit: true } });
  const by = new Map(sums.map((s) => [s.accountId, paiseOf(s._sum.debit) - paiseOf(s._sum.credit)]));
  return accounts.sort((a, b) => Number(b.code === 'CASH') - Number(a.code === 'CASH')).map((a) => ({ id: a.id, code: a.code, name: a.name, active: a.active, balance: by.get(a.id) ?? 0 }));
}

/** The account money moves through: Cash for cash, otherwise the chosen bank account or the first active one. */
export async function moneyAccountId(tx: Tx, businessId: string, mode: 'CASH' | 'UPI' | 'CARD' | 'BANK', accountId?: string | null) {
  const find = () => tx.account.findFirst({
    where: { businessId, isMoney: true, active: true, ...(mode === 'CASH' ? { code: 'CASH' } : { code: { not: 'CASH' }, ...(accountId && { id: accountId }) }) },
    orderBy: { code: 'asc' }, select: { id: true },
  });
  let a = await find();
  if (!a) { await accountIds(tx, businessId); a = await find(); } // a new shop has no accounts yet
  if (!a) throw new AppError('VALIDATION', mode === 'CASH' ? 'There is no cash account.' : 'Choose an active bank account.');
  return a.id;
}
