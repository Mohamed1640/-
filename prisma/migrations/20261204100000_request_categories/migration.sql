CREATE TYPE "OrderRequestCategory" AS ENUM ('RESTAURANT', 'PHARMACY', 'SUPERMARKET', 'MARKET', 'DRINKS', 'OTHER');

ALTER TABLE "Order"
  ADD COLUMN "requestCategory" "OrderRequestCategory",
  ADD COLUMN "requestDetails" TEXT,
  ADD COLUMN "quotedAt" TIMESTAMP(3);
