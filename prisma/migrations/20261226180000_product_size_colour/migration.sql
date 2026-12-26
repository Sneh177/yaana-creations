-- Optional size and colour (D-054). Each size and colour is a product of its own, with its own stock and barcode.
-- "pictureFromId": sizes added together share one picture, stored once.
ALTER TABLE "Product" ADD COLUMN "size" TEXT, ADD COLUMN "colour" TEXT, ADD COLUMN "pictureFromId" UUID;
ALTER TABLE "Product" ADD CONSTRAINT "Product_pictureFromId_fkey" FOREIGN KEY ("pictureFromId") REFERENCES "Product"("id") ON DELETE SET NULL ON UPDATE CASCADE;
