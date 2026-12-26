// Public health check for hosting: is the app up? Deliberately no database call (H4): a monitor calling this every few
// minutes must not keep the free-tier database awake. Database status is on the Admin dashboard.
export const dynamic = 'force-dynamic';

export function GET() {
  return Response.json({ ok: true, app: 'up' });
}
