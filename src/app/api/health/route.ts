// Public health check for hosting: is the app up and can it reach the database? Reveals no data.
import { getDb } from '@/server/db';

export const dynamic = 'force-dynamic';

export async function GET() {
  const t = Date.now();
  try {
    const db = await getDb();
    await db.$queryRaw`SELECT 1`;
    return Response.json({ ok: true, db: 'up', ms: Date.now() - t });
  } catch {
    return Response.json({ ok: false, db: 'down', ms: Date.now() - t }, { status: 503 });
  }
}
