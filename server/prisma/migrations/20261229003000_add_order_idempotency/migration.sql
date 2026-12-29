-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "idempotencyHash" TEXT,
ADD COLUMN     "idempotencyKey" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "Order_idempotencyKey_key" ON "Order"("idempotencyKey");

-- Ensure idempotencyKey and idempotencyHash are paired and key length is valid (8-128 chars)
ALTER TABLE "Order"
  ADD CONSTRAINT "Order_idempotency_pair_check"
    CHECK (
      ("idempotencyKey" IS NULL AND "idempotencyHash" IS NULL)
      OR (
        "idempotencyKey" IS NOT NULL
        AND "idempotencyHash" IS NOT NULL
        AND char_length(trim("idempotencyKey")) BETWEEN 8 AND 128
        AND "idempotencyKey" = trim("idempotencyKey")
        AND char_length(trim("idempotencyHash")) > 0
      )
    );
