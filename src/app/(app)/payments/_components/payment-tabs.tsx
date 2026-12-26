import { ButtonLink, PageHeader, Tabs } from '@/components/ui';
import { getTr } from '@/i18n/server';

export async function PaymentHead({ current, admin }: { current: string; admin: boolean }) {
  const tr = await getTr();
  return (
    <>
      <PageHeader title={tr('Payments')} actions={<>{admin && <ButtonLink href="/payments/new?kind=SUPPLIER">{tr('Pay a supplier')}</ButtonLink>}<ButtonLink variant="primary" href="/payments/new?kind=CUSTOMER">{tr('Receive money')}</ButtonLink></>} />
      <Tabs current={current} items={[{ href: '/payments', label: 'All payments' }, { href: '/payments/outstanding', label: 'Customers owe us' }, ...(admin ? [{ href: '/payments/outstanding?kind=SUPPLIER', label: 'We owe suppliers' }] : [])]} />
    </>
  );
}
