-- Finds the refund of a sales return. With 100,000 bills "Sales by payment mode" for a year took 60 s without it, 0.4 s with it
-- (docs/PERFORMANCE_REPORT.md). No new tables, so no RLS changes.
-- CreateIndex
CREATE INDEX "Payment_salesReturnId_idx" ON "Payment"("salesReturnId");
