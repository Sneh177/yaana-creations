// Shop logo: a Route Handler because a Server Action body stops at 1 MB including overhead. The body is the raw picture.
import { getDb } from '@/server/db';
import { authorize } from '@/server/auth/current-user';
import { AppError, toResult } from '@/server/errors';
import { forbidden, sameOrigin } from '@/server/http';
import { getLogo, LOGO_MAX, saveLogo } from '@/server/services/settings';

const STATUS: Record<string, number> = { SESSION_EXPIRED: 401, NOT_ALLOWED: 403, VALIDATION: 400 };
const fail = (e: unknown) => { const r = toResult(e, { action: 'logo' }); return Response.json(r, { status: (!r.ok && STATUS[r.code]) || 500 }); };

export async function GET() {
  try {
    const logo = await getLogo(await getDb(), (await authorize('settings.manage')).businessId);
    return logo ? new Response(logo.bytes, { headers: { 'Content-Type': logo.mime, 'Cache-Control': 'private, no-store' } }) : new Response(null, { status: 404 });
  } catch (e) { return fail(e); }
}
export async function POST(req: Request) {
  if (!sameOrigin(req)) return forbidden();
  try {
    const user = await authorize('settings.manage'), size = Number(req.headers.get('content-length') ?? NaN);
    if (!(size > 0 && size <= LOGO_MAX)) throw new AppError('VALIDATION', 'The logo must be 1 MB or smaller.'); // before reading the body
    await saveLogo(await getDb(), user, new Uint8Array(await req.arrayBuffer()));
    return Response.json({ ok: true, data: null });
  } catch (e) { return fail(e); }
}
export async function DELETE(req: Request) {
  if (!sameOrigin(req)) return forbidden();
  try { const user = await authorize('settings.manage'); await saveLogo(await getDb(), user, null); return Response.json({ ok: true, data: null }); } catch (e) { return fail(e); }
}
