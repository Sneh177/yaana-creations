import { titled } from '@/i18n/server';
import { PartyListPage, type Search } from '@/app/(app)/customers/_components/party-pages';

export const generateMetadata = titled('Suppliers');
export default function Page({ searchParams }: { searchParams: Search }) { return <PartyListPage kind="SUPPLIER" searchParams={searchParams} />; }
