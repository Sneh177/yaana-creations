import { redirect } from 'next/navigation';
import { cookies } from 'next/headers';
import { AppShell } from '@/components/shell/app-shell';
import { NAV } from '@/components/shell/nav';
import { getDb } from '@/server/db';
import { logout } from '@/server/auth/auth-service';
import { can } from '@/server/auth/permissions';
import { clearSessionCookie, requireUser, SESSION_COOKIE } from '@/server/auth/current-user';

async function signOut() {
  'use server';
  await logout(await getDb(), (await cookies()).get(SESSION_COOKIE)?.value);
  await clearSessionCookie();
  redirect('/login');
}

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  // Only show what this role may open; the pages check again on the server.
  const groups = NAV.map((g) => ({ ...g, items: g.items.filter((i) => can(user, i.action)) })).filter((g) => g.items.length);
  return (
    <AppShell groups={groups} user={{ name: user.name, role: user.role }} businessName={user.business.name} logout={signOut}>
      {children}
    </AppShell>
  );
}
