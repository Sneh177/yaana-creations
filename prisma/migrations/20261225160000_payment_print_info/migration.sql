-- Payment receipts and vouchers keep the shop and party details of the day (reprints never change). Protected by the existing
-- yc_final_header trigger, which allows only the cancel columns to change. No new tables, so no RLS changes.
-- AlterTable
ALTER TABLE "Payment" ADD COLUMN     "printInfo" JSONB;
