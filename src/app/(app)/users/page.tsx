import { titled } from '@/i18n/server';
import { getDb } from '@/server/db';
import { requirePermission } from '@/server/auth/current-user';
import { listUsers } from '@/server/services/users';
import { UsersScreen } from './users-screen';

export const generateMetadata = titled('Users');
export default async function UsersPage() {
  const me = await requirePermission('user.manage');
  return <UsersScreen users={await listUsers(await getDb(), me.businessId)} me={me.id} />;
}
