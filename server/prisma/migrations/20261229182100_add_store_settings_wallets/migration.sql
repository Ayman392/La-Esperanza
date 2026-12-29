-- CreateEnum
CREATE TYPE "WalletAccountType" AS ENUM ('PERSONAL', 'MERCHANT', 'AGENT');

-- AlterTable
ALTER TABLE "StoreSettings" ADD COLUMN     "bkashAccountType" "WalletAccountType" NOT NULL DEFAULT 'PERSONAL',
ADD COLUMN     "bkashNumber" TEXT,
ADD COLUMN     "nagadAccountType" "WalletAccountType" NOT NULL DEFAULT 'PERSONAL',
ADD COLUMN     "nagadNumber" TEXT;

-- Enforce valid normalized Bangladesh mobile format (01XXXXXXXXX) when a wallet number is set
ALTER TABLE "StoreSettings"
  ADD CONSTRAINT "StoreSettings_wallet_numbers_check"
    CHECK (
      ("bkashNumber" IS NULL OR "bkashNumber" ~ '^01[3-9][0-9]{8}$')
      AND ("nagadNumber" IS NULL OR "nagadNumber" ~ '^01[3-9][0-9]{8}$')
    );
