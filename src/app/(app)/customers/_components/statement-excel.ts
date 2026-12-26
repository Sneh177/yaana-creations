// The statement as an Excel download, with the same permission as the page.
import { getTr } from '@/i18n/server';
import { dayStart, fmtDate } from '@/lib/dates';
import { toXlsx, XLSX_TYPE } from '@/lib/xlsx';
import { getDb } from '@/server/db';
import { authorize } from '@/server/auth/current-user';
import { AppError, toResult } from '@/server/errors';
import { getParty, partyStatement, rangeOf, type PartyKind } from '@/server/services/parties';

export async function statementExcel(kind: PartyKind, req: Request, id: string) {
  try {
    const user = await authorize(kind === 'CUSTOMER' ? 'customer.manage' : 'supplier.manage'), db = await getDb();
    const party = await getParty(db, user.businessId, kind, id);
    if (!party) throw new AppError('NOT_FOUND', 'This customer or supplier was not found.');
    const q = new URL(req.url).searchParams, { from, to } = rangeOf(q.get('from'), q.get('to'));
    const s = await partyStatement(db, user.businessId, party, from, to);
    const tr = await getTr(), file = toXlsx({
      shop: user.business.name, title: `Statement of ${party.name}`, period: `${fmtDate(from)} to ${fmtDate(to)}`, notes: party.phone ? [`Phone ${party.phone}`] : [],
      tables: [{
        cols: [{ key: 'date', label: 'Date', kind: 'date' }, { key: 'text', label: 'Details', kind: 'text' }, { key: 'up', label: 'Added', kind: 'money' }, { key: 'down', label: 'Paid or returned', kind: 'money' }, { key: 'balance', label: 'Balance', kind: 'money' }],
        rows: [{ strong: true, cells: { date: dayStart(from), text: 'Balance before this date', balance: s.opening } }, ...s.rows.map((r) => ({ cells: { date: new Date(r.date), text: r.text, up: r.up || null, down: r.down || null, balance: r.balance } }))],
        foot: [{ cells: { date: dayStart(to), text: 'Balance', up: s.up, down: s.down, balance: s.closing } }],
      }],
    }, tr);
    return new Response(file, { headers: { 'Content-Type': XLSX_TYPE, 'Content-Disposition': `attachment; filename="statement-${from}-${to}.xlsx"`, 'Cache-Control': 'private, no-store' } });
  } catch (e) {
    const r = toResult(e, { action: 'statement-excel' }), status: Record<string, number> = { SESSION_EXPIRED: 401, NOT_ALLOWED: 403, NOT_FOUND: 404 };
    return Response.json(r, { status: (!r.ok && status[r.code]) || 500 });
  }
}
