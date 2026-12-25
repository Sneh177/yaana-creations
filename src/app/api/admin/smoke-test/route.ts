// Admin-only: runs the hosting smoke test (transactions, rollback, FOR UPDATE locking, RLS) on the live database.
// Used once after deploying to Amplify (HOSTING_AMPLIFY §8). POST so it cannot be triggered by a link.
import { getDb } from '@/server/db';
import { authorize } from '@/server/auth/current-user';
import { toResult } from '@/server/errors';
import { runSmokeTest } from '@/server/services/system';

export const dynamic = 'force-dynamic';

export async function POST(request: Request) {
  // SEC-09: same-origin only
  const origin = request.headers.get('origin');
  if (origin && new URL(origin).host !== new URL(request.url).host) return Response.json({ ok: false, code: 'NOT_ALLOWED' }, { status: 403 });
  try {
    await authorize('settings.manage');
    return Response.json(await runSmokeTest(await getDb()));
  } catch (e) {
    const r = toResult(e, { action: 'smoke-test' });
    const status = !r.ok && r.code === 'SESSION_EXPIRED' ? 401 : !r.ok && r.code === 'NOT_ALLOWED' ? 403 : 500;
    return Response.json(r, { status });
  }
}
