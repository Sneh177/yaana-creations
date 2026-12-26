// Product picture: a Route Handler like the shop logo, because the body is the raw picture.
import { z } from 'zod';
import { getDb } from '@/server/db';
import { authorize } from '@/server/auth/current-user';
import { AppError, toResult } from '@/server/errors';
import { forbidden, sameOrigin } from '@/server/http';
import { getProductImage, IMAGE_MAX, saveProductImage } from '@/server/services/product-image';

type Ctx = { params: Promise<{ id: string }> };
const STATUS: Record<string, number> = { SESSION_EXPIRED: 401, NOT_ALLOWED: 403, VALIDATION: 400, NOT_FOUND: 404 };
const fail = (e: unknown) => { const r = toResult(e, { action: 'product-image' }); return Response.json(r, { status: (!r.ok && STATUS[r.code]) || 500 }); };
const idOf = async (c: Ctx) => { const { id } = await c.params; if (!z.uuid().safeParse(id).success) throw new AppError('NOT_FOUND', 'This product was not found. Reload and try again.'); return id; };

export async function GET(_req: Request, ctx: Ctx) {
  try {
    const user = await authorize('product.view'), found = await getProductImage(await getDb(), user.businessId, await idOf(ctx));
    // the address carries the version (?v=), so the browser may keep the picture
    return found ? new Response(found.bytes, { headers: { 'Content-Type': found.mime, 'Cache-Control': 'private, max-age=31536000, immutable' } }) : new Response(null, { status: 404 });
  } catch (e) { return fail(e); }
}
export async function POST(req: Request, ctx: Ctx) {
  if (!sameOrigin(req)) return forbidden();
  try {
    const user = await authorize('product.manage'), size = Number(req.headers.get('content-length') ?? NaN);
    if (!(size > 0 && size <= IMAGE_MAX)) throw new AppError('VALIDATION', 'The picture must be 1 MB or smaller.'); // before reading the body
    await saveProductImage(await getDb(), user, await idOf(ctx), new Uint8Array(await req.arrayBuffer()));
    return Response.json({ ok: true, data: null });
  } catch (e) { return fail(e); }
}
export async function DELETE(req: Request, ctx: Ctx) {
  if (!sameOrigin(req)) return forbidden();
  try { const user = await authorize('product.manage'); await saveProductImage(await getDb(), user, await idOf(ctx), null); return Response.json({ ok: true, data: null }); } catch (e) { return fail(e); }
}
