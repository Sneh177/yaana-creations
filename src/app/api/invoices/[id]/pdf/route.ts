import { z } from 'zod';
import { pdfResponse } from '@/components/print/invoice-pdf';
import { getDb } from '@/server/db';
import { AppError, toResult } from '@/server/errors';
import { authorize } from '@/server/auth/current-user';
import { printableInvoice } from '@/server/services/print';

const STATUS: Partial<Record<string, number>> = { SESSION_EXPIRED: 401, NOT_ALLOWED: 403, NOT_FOUND: 404 };

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const user = await authorize('invoice.view'), { id } = await params;
    const doc = z.uuid().safeParse(id).success ? await printableInvoice(await getDb(), user.businessId, id) : null;
    if (!doc) throw new AppError('NOT_FOUND', 'This bill was not found.');
    return await pdfResponse(doc);
  } catch (e) {
    const r = toResult(e, { route: 'invoice.pdf' });
    return Response.json(r, { status: (!r.ok && STATUS[r.code]) || 500 });
  }
}
