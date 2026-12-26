-- Phase 6 core: optional MRP, credit-note round-off, held cart, stock cost difference, WhatsApp group link + customer consent,
-- and protection of payments and expenses. No new tables, so no RLS changes (L9 checklist).
-- AlterTable
ALTER TABLE "Business" ADD COLUMN     "whatsappGroupUrl" TEXT;

-- AlterTable
ALTER TABLE "Invoice" ADD COLUMN     "heldCart" JSONB;

-- AlterTable
ALTER TABLE "Party" ADD COLUMN     "groupInviteOk" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "Product" ADD COLUMN     "mrp" DECIMAL(14,2);

-- AlterTable
ALTER TABLE "SalesReturn" ADD COLUMN     "roundOff" DECIMAL(14,2) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "StockMovement" ADD COLUMN     "costDiff" DECIMAL(14,2) NOT NULL DEFAULT 0;

-- CreateIndex
CREATE INDEX "SalesReturn_businessId_date_idx" ON "SalesReturn"("businessId", "date");


ALTER TABLE "Product" ADD CONSTRAINT "yc_product_mrp" CHECK (mrp IS NULL OR mrp >= 0);

-- Payments and expenses are final from creation: never edited or deleted; the only change is FINAL → CANCELLED with its details.
ALTER TABLE "Payment" ADD CONSTRAINT "yc_payment_not_held" CHECK (status <> 'HELD');
ALTER TABLE "Payment" ADD CONSTRAINT "yc_payment_cancelled_at" CHECK (("cancelledAt" IS NOT NULL) = (status = 'CANCELLED'));
ALTER TABLE "Expense" ADD CONSTRAINT "yc_expense_not_held" CHECK (status <> 'HELD');
ALTER TABLE "Expense" ADD CONSTRAINT "yc_expense_cancelled_at" CHECK (("cancelledAt" IS NOT NULL) = (status = 'CANCELLED'));
CREATE TRIGGER yc_final_header BEFORE UPDATE OR DELETE ON "Payment" FOR EACH ROW
  EXECUTE FUNCTION yc_final_header('cancelledAt', 'cancelReason');
CREATE TRIGGER yc_final_header BEFORE UPDATE OR DELETE ON "Expense" FOR EACH ROW
  EXECUTE FUNCTION yc_final_header('cancelledAt', 'cancelReason');
CREATE TRIGGER yc_append_only BEFORE UPDATE OR DELETE ON "PaymentAllocation" FOR EACH ROW EXECUTE FUNCTION yc_append_only();
