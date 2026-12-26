-- Shop and party details as printed on the day, kept on the finished document. No new tables, so no RLS changes.
-- AlterTable
ALTER TABLE "Invoice" ADD COLUMN     "printInfo" JSONB;

-- AlterTable
ALTER TABLE "PurchaseReturn" ADD COLUMN     "printInfo" JSONB;

-- AlterTable
ALTER TABLE "SalesReturn" ADD COLUMN     "printInfo" JSONB;

