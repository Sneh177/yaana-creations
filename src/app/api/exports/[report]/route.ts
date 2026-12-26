// Excel download of any report (API_SPECIFICATION §3). Same permission check and same figures as the screen; always the whole list.
import { getTr } from '@/i18n/server';
import { toXlsx, XLSX_TYPE } from '@/lib/xlsx';
import { authorize } from '@/server/auth/current-user';
import { getDb } from '@/server/db';
import { AppError, toResult } from '@/server/errors';
import { isReport, readAsk, REPORTS, reportSheet, runReport } from '@/server/services/reports';

const STATUS: Record<string, number> = { SESSION_EXPIRED: 401, NOT_ALLOWED: 403, NOT_FOUND: 404 };

export async function GET(request: Request, { params }: { params: Promise<{ report: string }> }) {
  try {
    const id = (await params).report;
    if (!isReport(id)) { await authorize('report.ownSales'); throw new AppError('NOT_FOUND', 'There is no such report.'); }
    const user = await authorize(REPORTS[id].action), ask = readAsk(id, Object.fromEntries(new URL(request.url).searchParams));
    // shortcut: the file is built in memory; stream it if a shop ever exports more than about 100,000 rows at once
    const file = toXlsx(reportSheet(id, ask.range, await runReport(await getDb(), user, id, { ...ask, page: null }), user.business.name), await getTr());
    return new Response(file, { headers: { 'content-type': XLSX_TYPE, 'content-disposition': `attachment; filename="${id}-${ask.range.from}-to-${ask.range.to}.xlsx"`, 'cache-control': 'private, no-store' } });
  } catch (e) {
    const r = toResult(e, { action: 'export' });
    return Response.json(r, { status: r.ok ? 500 : STATUS[r.code] ?? 500 });
  }
}
