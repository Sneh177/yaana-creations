import { titled } from '@/i18n/server';
import { PartyDetailPage, type Params, type Search } from '@/app/(app)/customers/_components/party-pages';

export const generateMetadata = titled('Customer');
export default function Page(p: { params: Params; searchParams: Search }) { return <PartyDetailPage kind="CUSTOMER" params={p.params} searchParams={p.searchParams} />; }
