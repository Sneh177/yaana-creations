import { Alert, PageHeader } from '@/components/ui';
import { requireUser } from '@/server/auth/current-user';
import { PasswordForm } from './password-form';
import { getTr, titled } from '@/i18n/server';

export const generateMetadata = titled('Change password');
// requireUser, not requirePermission: people who must first replace a password set by the Admin are sent here.
export default async function PasswordPage() {
  const tr = await getTr();
  const { mustChangePw } = await requireUser();
  return <div className="mx-auto max-w-md"><PageHeader title={tr('Change password')} />
    {mustChangePw && <div className="mb-4"><Alert tone="info">{tr('Please choose your own password before you continue.')}</Alert></div>}
    <PasswordForm /></div>;
}
