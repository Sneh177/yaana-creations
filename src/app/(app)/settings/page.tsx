import { PageHeader, Tabs } from '@/components/ui';
import { getDb } from '@/server/db';
import { requirePermission } from '@/server/auth/current-user';
import { getSeries, getSettings, hasProducts, LABEL_LAYOUTS, listAccounts } from '@/server/services/settings';
import { AccountsPanel } from './_components/accounts-panel';
import { BillingForm, OtherForm, PrintingForm, SeriesPanel, ShopForm } from './_components/settings-forms';
import { WhatsappPanel } from './_components/whatsapp-panel';
import { autoSendAllowed, getWhatsappStatus } from '@/server/services/whatsapp';
import { getTr, titled } from '@/i18n/server';

export const generateMetadata = titled('Settings');
const TABS = { shop: 'Shop', billing: 'Billing', printing: 'Printing', accounts: 'Money accounts', other: 'WhatsApp and sign-out' } as const;

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ tab?: string | string[] }> }) {
  const tr = await getTr();
  const user = await requirePermission('settings.manage'), db = await getDb(), t = (await searchParams).tab;
  const tab = (typeof t === 'string' && Object.hasOwn(TABS, t) ? t : 'shop') as keyof typeof TABS, s = await getSettings(db, user.businessId);
  return (
    <div className="mx-auto max-w-[900px]">
      <PageHeader title={tr('Settings')} />
      <Tabs current={`/settings?tab=${tab}`} items={Object.entries(TABS).map(([k, label]) => ({ href: `/settings?tab=${k}`, label }))} />
      <div className="grid gap-4">
        {tab === 'shop' && <ShopForm s={s} />}
        {tab === 'billing' && <><BillingForm s={s} pricesLocked={await hasProducts(db, user.businessId)} /><SeriesPanel {...await getSeries(db, user.businessId)} /></>}
        {tab === 'printing' && <PrintingForm s={s} layouts={LABEL_LAYOUTS} />}
        {tab === 'accounts' && <AccountsPanel accounts={await listAccounts(db, user.businessId)} />}
        {tab === 'other' && <>{autoSendAllowed() && <WhatsappPanel initial={await getWhatsappStatus(db, user.businessId)} />}<OtherForm s={s} /></>}
      </div>
    </div>
  );
}
