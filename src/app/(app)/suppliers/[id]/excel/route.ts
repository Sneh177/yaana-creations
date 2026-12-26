import { statementExcel } from '@/app/(app)/customers/_components/statement-excel';

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) { return statementExcel('SUPPLIER', req, (await params).id); }
