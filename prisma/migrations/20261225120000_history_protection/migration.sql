-- Phase 6.0 H1 + H7 (docs/PHASE6_PLAN.md §1a): login attempt result; history protection (append-only tables, final documents,
-- RESTRICT foreign keys, CHECK rules, indexes). Errors raised here start with "YC_HISTORY" so the app can show a plain message.
-- These triggers stop mistakes and bugs; the app role owns the tables, so they are not a defence against a hostile owner.
-- CreateEnum
CREATE TYPE "LoginResult" AS ENUM ('PENDING', 'REFUSED', 'FAILED', 'SUCCESS');

-- DropForeignKey
ALTER TABLE "AuditLog" DROP CONSTRAINT "AuditLog_userId_fkey";

-- DropForeignKey
ALTER TABLE "Invoice" DROP CONSTRAINT "Invoice_partyId_fkey";

-- DropForeignKey
ALTER TABLE "LedgerEntry" DROP CONSTRAINT "LedgerEntry_partyId_fkey";

-- DropForeignKey
ALTER TABLE "Payment" DROP CONSTRAINT "Payment_invoiceId_fkey";

-- DropForeignKey
ALTER TABLE "Payment" DROP CONSTRAINT "Payment_partyId_fkey";

-- DropForeignKey
ALTER TABLE "Payment" DROP CONSTRAINT "Payment_purchaseId_fkey";

-- DropForeignKey
ALTER TABLE "PaymentAllocation" DROP CONSTRAINT "PaymentAllocation_invoiceId_fkey";

-- DropForeignKey
ALTER TABLE "PaymentAllocation" DROP CONSTRAINT "PaymentAllocation_purchaseId_fkey";

-- AlterTable (H1): keep old attempts' meaning before dropping "success"
ALTER TABLE "LoginAttempt" ADD COLUMN "result" "LoginResult" NOT NULL DEFAULT 'PENDING';
UPDATE "LoginAttempt" SET "result" = CASE WHEN "success" THEN 'SUCCESS'::"LoginResult" ELSE 'FAILED'::"LoginResult" END;
ALTER TABLE "LoginAttempt" DROP COLUMN "success";

-- CreateIndex
CREATE INDEX "InvoiceLine_productId_idx" ON "InvoiceLine"("productId");

-- CreateIndex
CREATE INDEX "LedgerEntry_journalId_idx" ON "LedgerEntry"("journalId");

-- CreateIndex
CREATE INDEX "Payment_invoiceId_idx" ON "Payment"("invoiceId");

-- CreateIndex
CREATE INDEX "PaymentAllocation_paymentId_idx" ON "PaymentAllocation"("paymentId");

-- CreateIndex
CREATE INDEX "SalesReturn_invoiceId_idx" ON "SalesReturn"("invoiceId");

-- CreateIndex
CREATE INDEX "SalesReturnLine_salesReturnId_idx" ON "SalesReturnLine"("salesReturnId");

-- CreateIndex
CREATE INDEX "SalesReturnLine_invoiceLineId_idx" ON "SalesReturnLine"("invoiceLineId");

-- AddForeignKey
ALTER TABLE "StockAdjustment" ADD CONSTRAINT "StockAdjustment_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_partyId_fkey" FOREIGN KEY ("partyId") REFERENCES "Party"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_cancelledById_fkey" FOREIGN KEY ("cancelledById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesReturn" ADD CONSTRAINT "SalesReturn_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Purchase" ADD CONSTRAINT "Purchase_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Purchase" ADD CONSTRAINT "Purchase_cancelledById_fkey" FOREIGN KEY ("cancelledById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseReturn" ADD CONSTRAINT "PurchaseReturn_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_partyId_fkey" FOREIGN KEY ("partyId") REFERENCES "Party"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_purchaseId_fkey" FOREIGN KEY ("purchaseId") REFERENCES "Purchase"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_salesReturnId_fkey" FOREIGN KEY ("salesReturnId") REFERENCES "SalesReturn"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_purchaseReturnId_fkey" FOREIGN KEY ("purchaseReturnId") REFERENCES "PurchaseReturn"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentAllocation" ADD CONSTRAINT "PaymentAllocation_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PaymentAllocation" ADD CONSTRAINT "PaymentAllocation_purchaseId_fkey" FOREIGN KEY ("purchaseId") REFERENCES "Purchase"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LedgerEntry" ADD CONSTRAINT "LedgerEntry_partyId_fkey" FOREIGN KEY ("partyId") REFERENCES "Party"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;



-- ───────────── Append-only tables: StockMovement, LedgerEntry, Journal, AuditLog ─────────────
CREATE FUNCTION yc_append_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'YC_HISTORY: % rows are permanent; correct them with a new reversal or adjustment entry', TG_TABLE_NAME;
END $$;
CREATE TRIGGER yc_append_only BEFORE UPDATE OR DELETE ON "StockMovement" FOR EACH ROW EXECUTE FUNCTION yc_append_only();
CREATE TRIGGER yc_append_only BEFORE UPDATE OR DELETE ON "LedgerEntry"   FOR EACH ROW EXECUTE FUNCTION yc_append_only();
CREATE TRIGGER yc_append_only BEFORE UPDATE OR DELETE ON "Journal"       FOR EACH ROW EXECUTE FUNCTION yc_append_only();
CREATE TRIGGER yc_append_only BEFORE UPDATE OR DELETE ON "AuditLog"      FOR EACH ROW EXECUTE FUNCTION yc_append_only();

-- ───────────── Final document headers ─────────────
-- Once a document is not HELD, only the listed columns may change; status may only go FINAL → CANCELLED; it is never deleted.
-- Arguments: the columns that stay changeable. Held invoices stay fully changeable (and may be discarded).
CREATE FUNCTION yc_final_header() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  o jsonb := to_jsonb(OLD);
  n jsonb;
  allowed text[] := TG_ARGV;
BEGIN
  IF o->>'status' = 'HELD' THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'YC_HISTORY: a final % cannot be deleted; cancel it or make a return instead', TG_TABLE_NAME;
  END IF;
  n := to_jsonb(NEW);
  IF (n - allowed - 'status') IS DISTINCT FROM (o - allowed - 'status') THEN
    RAISE EXCEPTION 'YC_HISTORY: a final % cannot be edited; cancel it or make a return instead', TG_TABLE_NAME;
  END IF;
  IF (n->>'status') IS DISTINCT FROM (o->>'status') AND NOT (o->>'status' = 'FINAL' AND n->>'status' = 'CANCELLED') THEN
    RAISE EXCEPTION 'YC_HISTORY: % status can only change from FINAL to CANCELLED', TG_TABLE_NAME;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER yc_final_header BEFORE UPDATE OR DELETE ON "Invoice" FOR EACH ROW
  EXECUTE FUNCTION yc_final_header('cancelledAt', 'cancelledById', 'cancelReason', 'amountPaid', 'amountReturned', 'shareToken', 'updatedAt');
CREATE TRIGGER yc_final_header BEFORE UPDATE OR DELETE ON "Purchase" FOR EACH ROW
  EXECUTE FUNCTION yc_final_header('cancelledAt', 'cancelledById', 'cancelReason', 'amountPaid', 'amountReturned');
-- returns are final from creation and have no status; a later refund updates the refunded amount
CREATE TRIGGER yc_final_header BEFORE UPDATE OR DELETE ON "SalesReturn" FOR EACH ROW
  EXECUTE FUNCTION yc_final_header('refundedAmount');
CREATE TRIGGER yc_final_header BEFORE UPDATE OR DELETE ON "PurchaseReturn" FOR EACH ROW
  EXECUTE FUNCTION yc_final_header('refundReceived');

-- ───────────── Lines of final documents ─────────────
-- Arguments: parent table, the line's parent-id column. Once the parent is final: no edits (except returnedQty), no deletes,
-- and no new lines unless the parent was written in this same transaction (purchases/returns are created with their lines).
-- Invoices: write the lines while HELD, then set FINAL (a final invoice row written in this transaction also qualifies).
CREATE FUNCTION yc_final_line() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  parent_id uuid := (to_jsonb(CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END)->>TG_ARGV[1])::uuid;
  p_status text;
  p_this_tx boolean;
BEGIN
  EXECUTE format('SELECT to_jsonb(p)->>''status'', p.xmin = pg_current_xact_id()::xid FROM %I p WHERE p.id = $1', TG_ARGV[0])
    INTO p_status, p_this_tx USING parent_id;
  IF p_status = 'HELD' THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF p_this_tx IS NOT TRUE THEN
      RAISE EXCEPTION 'YC_HISTORY: lines cannot be added to a final %', TG_ARGV[0];
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'YC_HISTORY: lines of a final % cannot be deleted', TG_ARGV[0];
  END IF;
  IF (to_jsonb(NEW) - 'returnedQty') IS DISTINCT FROM (to_jsonb(OLD) - 'returnedQty') THEN
    RAISE EXCEPTION 'YC_HISTORY: lines of a final % cannot be edited', TG_ARGV[0];
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER yc_final_line BEFORE INSERT OR UPDATE OR DELETE ON "InvoiceLine" FOR EACH ROW
  EXECUTE FUNCTION yc_final_line('Invoice', 'invoiceId');
CREATE TRIGGER yc_final_line BEFORE INSERT OR UPDATE OR DELETE ON "SalesReturnLine" FOR EACH ROW
  EXECUTE FUNCTION yc_final_line('SalesReturn', 'salesReturnId');
CREATE TRIGGER yc_final_line BEFORE INSERT OR UPDATE OR DELETE ON "PurchaseLine" FOR EACH ROW
  EXECUTE FUNCTION yc_final_line('Purchase', 'purchaseId');
CREATE TRIGGER yc_final_line BEFORE INSERT OR UPDATE OR DELETE ON "PurchaseReturnLine" FOR EACH ROW
  EXECUTE FUNCTION yc_final_line('PurchaseReturn', 'purchaseReturnId');

-- ───────────── CHECK rules (R9). Allowed negatives, no sign check: StockMovement qtyChange/valueChange/qtyAfter,
-- StockAdjustment.qtyChange, Product.stockQty, every roundOff column. ─────────────
ALTER TABLE "Invoice" ADD CONSTRAINT "yc_invoice_number_when_final" CHECK (
  (status = 'HELD' AND number IS NULL AND seq IS NULL AND "fyCode" IS NULL)
  OR (status <> 'HELD' AND number IS NOT NULL AND seq IS NOT NULL AND "fyCode" IS NOT NULL));
ALTER TABLE "Invoice" ADD CONSTRAINT "yc_invoice_cancelled_at" CHECK (("cancelledAt" IS NOT NULL) = (status = 'CANCELLED'));
ALTER TABLE "Purchase" ADD CONSTRAINT "yc_purchase_not_held" CHECK (status <> 'HELD');
ALTER TABLE "Purchase" ADD CONSTRAINT "yc_purchase_cancelled_at" CHECK (("cancelledAt" IS NOT NULL) = (status = 'CANCELLED'));

ALTER TABLE "InvoiceLine" ADD CONSTRAINT "yc_invoice_line_amounts" CHECK (
  qty > 0 AND "unitPrice" >= 0 AND "discountAmount" >= 0 AND "billDiscountShare" >= 0 AND "taxableValue" >= 0
  AND cgst >= 0 AND sgst >= 0 AND igst >= 0 AND "lineTotal" >= 0 AND "unitCost" >= 0 AND "costTotal" >= 0
  AND "returnedQty" >= 0 AND "returnedQty" <= qty);
ALTER TABLE "PurchaseLine" ADD CONSTRAINT "yc_purchase_line_amounts" CHECK (
  qty > 0 AND "unitPrice" >= 0 AND "discountAmount" >= 0 AND "taxableValue" >= 0
  AND cgst >= 0 AND sgst >= 0 AND igst >= 0 AND "lineTotal" >= 0 AND "unitCost" >= 0 AND "costTotal" >= 0
  AND "returnedQty" >= 0 AND "returnedQty" <= qty);
ALTER TABLE "SalesReturnLine" ADD CONSTRAINT "yc_sales_return_line_amounts" CHECK (
  qty > 0 AND "taxableValue" >= 0 AND cgst >= 0 AND sgst >= 0 AND igst >= 0 AND "lineTotal" >= 0
  AND "unitCost" >= 0 AND "costTotal" >= 0);
ALTER TABLE "PurchaseReturnLine" ADD CONSTRAINT "yc_purchase_return_line_amounts" CHECK (
  qty > 0 AND "taxableValue" >= 0 AND cgst >= 0 AND sgst >= 0 AND igst >= 0 AND "lineTotal" >= 0
  AND "unitCost" >= 0 AND "costTotal" >= 0);
ALTER TABLE "Payment" ADD CONSTRAINT "yc_payment_amount" CHECK (amount >= 0);
ALTER TABLE "PaymentAllocation" ADD CONSTRAINT "yc_allocation_amount" CHECK (amount >= 0);
ALTER TABLE "Expense" ADD CONSTRAINT "yc_expense_amount" CHECK (amount >= 0 AND "gstAmount" >= 0);
ALTER TABLE "Product" ADD CONSTRAINT "yc_product_prices" CHECK ("salePrice" >= 0 AND "purchasePrice" >= 0 AND "avgCost" >= 0);

-- No new tables in this migration, so no RLS changes (L9 checklist: every new table gets ENABLE ROW LEVEL SECURITY and
-- REVOKE ALL ... FROM anon, authenticated, as in 20261225081040_lock_tables_rls).
