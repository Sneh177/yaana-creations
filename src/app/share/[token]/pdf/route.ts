import { pdfResponse } from '@/components/print/invoice-pdf';
import { getDb } from '@/server/db';
import { toResult } from '@/server/errors';
import { printableInvoice } from '@/server/services/print';
import { sharedInvoice } from '@/server/services/share';

// Public: the secret token is the permission. A wrong or revoked link gives 404.
export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  try {
    const db = await getDb(), i = await sharedInvoice(db, (await params).token);
    const doc = i && await printableInvoice(db, i.businessId, i.id);
    return doc ? await pdfResponse(doc) : new Response('This link does not work any more.', { status: 404 });
  } catch (e) {
    toResult(e, { route: 'share.pdf' }); // logs it, without the token
    return new Response('Something went wrong. Please try again.', { status: 500 });
  }
}
