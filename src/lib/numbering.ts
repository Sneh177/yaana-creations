// Pure helpers for document numbers (TECHNICAL_ARCHITECTURE §9). Indian financial year: 1 April – 31 March, IST.

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

/** "2627" for any date in FY 2026-27. Uses India time so a bill at 00:30 on 1 April lands in the new year. */
export function fyCode(date: Date): string {
  const ist = new Date(date.getTime() + IST_OFFSET_MS);
  const y = ist.getUTCFullYear(), startYear = ist.getUTCMonth() >= 3 ? y : y - 1;
  const two = (n: number) => String(n % 100).padStart(2, '0');
  return two(startYear) + two(startYear + 1);
}

/** Default prefixes, e.g. INV/26-27/ */
export function defaultPrefix(type: 'INVOICE' | 'CREDIT_NOTE' | 'DEBIT_NOTE' | 'PURCHASE', fy: string): string {
  const tag = { INVOICE: 'INV', CREDIT_NOTE: 'CN', DEBIT_NOTE: 'DN', PURCHASE: 'PUR' }[type];
  return `${tag}/${fy.slice(0, 2)}-${fy.slice(2)}/`;
}

/** The shop's own prefix goes on into the next year; a year written inside it moves on ("YC/26-27/" → "YC/27-28/"). */
export const carryPrefix = (prefix: string, from: string, to: string) =>
  prefix.replace(`${from.slice(0, 2)}-${from.slice(2)}`, `${to.slice(0, 2)}-${to.slice(2)}`).replace(from, to);

export const formatDocNumber = (prefix: string, seq: number) => prefix + String(seq).padStart(4, '0');
