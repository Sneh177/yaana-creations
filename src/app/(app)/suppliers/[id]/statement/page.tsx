import { titled } from '@/i18n/server';
import { PartyStatementPage, type Params, type Search } from '@/app/(app)/customers/_components/party-pages';

export const generateMetadata = titled('Statement');
export default function Page(p: { params: Params; searchParams: Search }) { return <PartyStatementPage kind="SUPPLIER" params={p.params} searchParams={p.searchParams} />; }
