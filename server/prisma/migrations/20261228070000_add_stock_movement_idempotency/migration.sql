-- AlterTable
ALTER TABLE "StockMovement" ADD COLUMN     "idempotencyHash" TEXT,
ADD COLUMN     "idempotencyKey" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "StockMovement_idempotencyKey_key" ON "StockMovement"("idempotencyKey");

-- Ensure non-empty idempotency keys always store a payload hash
ALTER TABLE "StockMovement"
  ADD CONSTRAINT "StockMovement_idempotency_pair_check"
    CHECK (
      ("idempotencyKey" IS NULL AND "idempotencyHash" IS NULL)
      OR (
        coalesce(length(trim("idempotencyKey")), 0) > 0
        AND coalesce(length(trim("idempotencyHash")), 0) > 0
      )
    );
