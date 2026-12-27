-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('OWNER', 'STAFF', 'MEMBER');

-- CreateEnum
CREATE TYPE "PerfumeGender" AS ENUM ('MEN', 'WOMEN', 'UNISEX');

-- CreateEnum
CREATE TYPE "VariantSize" AS ENUM ('TESTER_1_5ML', 'BOTTLE_15ML', 'BOTTLE_30ML');

-- CreateEnum
CREATE TYPE "DeliveryArea" AS ENUM ('INSIDE_DHAKA', 'OUTSIDE_DHAKA', 'IN_PERSON');

-- CreateEnum
CREATE TYPE "OrderChannel" AS ENUM ('WEBSITE', 'WHATSAPP', 'MESSENGER', 'OTHER_SOCIAL', 'QUICK_SALE');

-- CreateEnum
CREATE TYPE "OrderStatus" AS ENUM ('NEW', 'CONFIRMED', 'PACKED', 'SENT_TO_PATHAO', 'DELIVERED', 'CANCELLED', 'RETURNED');

-- CreateEnum
CREATE TYPE "BundleType" AS ENUM ('PICK_3_15ML', 'PICK_3_30ML');

-- CreateEnum
CREATE TYPE "OrderItemType" AS ENUM ('STANDARD', 'BUNDLE_ITEM', 'FREE_TESTER');

-- CreateEnum
CREATE TYPE "PaymentMethod" AS ENUM ('CASH', 'COD', 'BKASH', 'NAGAD');

-- CreateEnum
CREATE TYPE "PaymentPurpose" AS ENUM ('ADVANCE_DELIVERY', 'ORDER_PAYMENT', 'COD_COLLECTION', 'DUE_SETTLEMENT', 'REFUND');

-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('PENDING_VERIFICATION', 'VERIFIED', 'DUE_FROM_COURIER', 'DUE_FROM_CUSTOMER', 'REJECTED', 'REFUNDED');

-- CreateEnum
CREATE TYPE "MoneyHolderType" AS ENUM ('PARTNER', 'COURIER', 'CUSTOMER_DUE');

-- CreateEnum
CREATE TYPE "ExpenseCategory" AS ENUM ('COURIER_CHARGE', 'MATERIALS', 'PACKAGING', 'MARKETING', 'OPERATIONS', 'OTHER');

-- CreateEnum
CREATE TYPE "ExpensePayerType" AS ENUM ('PARTNER_PERSONAL', 'BUSINESS_CASH');

-- CreateEnum
CREATE TYPE "StockMovementType" AS ENUM ('BATCH_FILL', 'ORDER_RESERVE', 'ORDER_RELEASE', 'ORDER_DISPATCH', 'QUICK_SALE', 'RETURN_RESTOCK', 'RETURN_WRITEOFF', 'DAMAGED_WRITEOFF', 'ADJUSTMENT');

-- CreateEnum
CREATE TYPE "AuditEntityType" AS ENUM ('PRODUCT', 'VARIANT', 'BATCH', 'STOCK', 'ORDER', 'PAYMENT', 'EXPENSE', 'CUSTOMER', 'STORE_SETTINGS', 'USER');

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT,
    "role" "UserRole" NOT NULL DEFAULT 'MEMBER',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "twoFactorEnabled" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Product" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "inspiredBy" TEXT NOT NULL,
    "gender" "PerfumeGender" NOT NULL,
    "concentration" TEXT NOT NULL DEFAULT 'EDP',
    "description" TEXT,
    "topNotes" TEXT[],
    "heartNotes" TEXT[],
    "baseNotes" TEXT[],
    "longevity" TEXT,
    "projection" TEXT,
    "seasons" TEXT[],
    "occasions" TEXT[],
    "imageUrls" TEXT[],
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Product_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProductVariant" (
    "id" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "sku" TEXT NOT NULL,
    "sizeType" "VariantSize" NOT NULL,
    "sizeLabel" TEXT NOT NULL,
    "priceBdt" INTEGER NOT NULL,
    "costBdt" INTEGER,
    "stockOnHand" INTEGER NOT NULL DEFAULT 0,
    "stockReserved" INTEGER NOT NULL DEFAULT 0,
    "lowStockThreshold" INTEGER NOT NULL DEFAULT 5,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProductVariant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Batch" (
    "id" TEXT NOT NULL,
    "batchNumber" TEXT NOT NULL,
    "variantId" TEXT NOT NULL,
    "initialQty" INTEGER NOT NULL,
    "remainingQty" INTEGER NOT NULL,
    "filledAt" TIMESTAMP(3) NOT NULL,
    "notes" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Batch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StockMovement" (
    "id" TEXT NOT NULL,
    "variantId" TEXT NOT NULL,
    "batchId" TEXT,
    "orderId" TEXT,
    "orderItemId" TEXT,
    "type" "StockMovementType" NOT NULL,
    "quantityDelta" INTEGER NOT NULL,
    "reservedDelta" INTEGER NOT NULL DEFAULT 0,
    "reason" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StockMovement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Customer" (
    "id" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "defaultAddress" TEXT,
    "defaultArea" "DeliveryArea",
    "notes" TEXT,
    "userId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Customer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Order" (
    "id" TEXT NOT NULL,
    "orderNumber" TEXT NOT NULL,
    "customerId" TEXT,
    "channel" "OrderChannel" NOT NULL,
    "status" "OrderStatus" NOT NULL DEFAULT 'NEW',
    "deliveryArea" "DeliveryArea" NOT NULL,
    "shippingName" TEXT,
    "shippingPhone" TEXT,
    "shippingAddress" TEXT,
    "itemsSubtotalBdt" INTEGER NOT NULL,
    "discountBdt" INTEGER NOT NULL DEFAULT 0,
    "deliveryChargeBdt" INTEGER NOT NULL DEFAULT 0,
    "totalBdt" INTEGER NOT NULL,
    "advanceRequiredBdt" INTEGER NOT NULL DEFAULT 0,
    "courierName" TEXT,
    "trackingNumber" TEXT,
    "confirmedAt" TIMESTAMP(3),
    "packedAt" TIMESTAMP(3),
    "dispatchedAt" TIMESTAMP(3),
    "deliveredAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "returnedAt" TIMESTAMP(3),
    "customerNote" TEXT,
    "adminNote" TEXT,
    "createdById" TEXT,
    "confirmedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Order_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrderBundle" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "bundleType" "BundleType" NOT NULL,
    "bundleTitle" TEXT NOT NULL,
    "bundlePriceBdt" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrderBundle_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrderItem" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "orderBundleId" TEXT,
    "variantId" TEXT NOT NULL,
    "itemType" "OrderItemType" NOT NULL,
    "productNameSnapshot" TEXT NOT NULL,
    "sizeLabelSnapshot" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unitPriceBdt" INTEGER NOT NULL,
    "lineTotalBdt" INTEGER NOT NULL,
    "unitCostBdt" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OrderItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OrderItemBatch" (
    "id" TEXT NOT NULL,
    "orderItemId" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "restockedQty" INTEGER NOT NULL DEFAULT 0,
    "writtenOffQty" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OrderItemBatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Payment" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "purpose" "PaymentPurpose" NOT NULL DEFAULT 'ORDER_PAYMENT',
    "status" "PaymentStatus" NOT NULL,
    "amountBdt" INTEGER NOT NULL,
    "transactionId" TEXT,
    "senderNumber" TEXT,
    "holderType" "MoneyHolderType" NOT NULL,
    "holderUserId" TEXT,
    "courierName" TEXT,
    "verifiedById" TEXT,
    "verifiedAt" TIMESTAMP(3),
    "receivedAt" TIMESTAMP(3),
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Payment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Expense" (
    "id" TEXT NOT NULL,
    "expenseDate" TIMESTAMP(3) NOT NULL,
    "category" "ExpenseCategory" NOT NULL,
    "amountBdt" INTEGER NOT NULL,
    "paidByType" "ExpensePayerType" NOT NULL,
    "paidByUserId" TEXT NOT NULL,
    "orderId" TEXT,
    "note" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Expense_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StoreSettings" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "deliveryInsideDhakaBdt" INTEGER NOT NULL DEFAULT 60,
    "deliveryOutsideDhakaBdt" INTEGER NOT NULL DEFAULT 120,
    "requireAdvanceOutsideDhaka" BOOLEAN NOT NULL DEFAULT true,
    "bundle3x15mlPriceBdt" INTEGER NOT NULL DEFAULT 1099,
    "bundle3x30mlPriceBdt" INTEGER NOT NULL DEFAULT 1999,
    "minStandaloneTesters" INTEGER NOT NULL DEFAULT 3,
    "freeTesterOn3x15mlEnabled" BOOLEAN NOT NULL DEFAULT true,
    "freeTesterEvery15mlCount" INTEGER NOT NULL DEFAULT 3,
    "freeTesterAppliesToBundle" BOOLEAN NOT NULL DEFAULT true,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StoreSettings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" TEXT NOT NULL,
    "actorUserId" TEXT,
    "entityType" "AuditEntityType" NOT NULL,
    "entityId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "beforeData" JSONB,
    "afterData" JSONB,
    "reason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "User_phone_key" ON "User"("phone");

-- CreateIndex
CREATE INDEX "User_role_idx" ON "User"("role");

-- CreateIndex
CREATE UNIQUE INDEX "Product_slug_key" ON "Product"("slug");

-- CreateIndex
CREATE INDEX "Product_isActive_gender_idx" ON "Product"("isActive", "gender");

-- CreateIndex
CREATE INDEX "Product_name_idx" ON "Product"("name");

-- CreateIndex
CREATE INDEX "Product_inspiredBy_idx" ON "Product"("inspiredBy");

-- CreateIndex
CREATE UNIQUE INDEX "ProductVariant_sku_key" ON "ProductVariant"("sku");

-- CreateIndex
CREATE INDEX "ProductVariant_sizeType_isActive_idx" ON "ProductVariant"("sizeType", "isActive");

-- CreateIndex
CREATE INDEX "ProductVariant_stockOnHand_lowStockThreshold_idx" ON "ProductVariant"("stockOnHand", "lowStockThreshold");

-- CreateIndex
CREATE UNIQUE INDEX "ProductVariant_productId_sizeType_key" ON "ProductVariant"("productId", "sizeType");

-- CreateIndex
CREATE UNIQUE INDEX "Batch_batchNumber_key" ON "Batch"("batchNumber");

-- CreateIndex
CREATE INDEX "Batch_variantId_filledAt_idx" ON "Batch"("variantId", "filledAt");

-- CreateIndex
CREATE INDEX "StockMovement_variantId_createdAt_idx" ON "StockMovement"("variantId", "createdAt");

-- CreateIndex
CREATE INDEX "StockMovement_orderId_idx" ON "StockMovement"("orderId");

-- CreateIndex
CREATE INDEX "StockMovement_batchId_idx" ON "StockMovement"("batchId");

-- CreateIndex
CREATE INDEX "StockMovement_type_createdAt_idx" ON "StockMovement"("type", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "Customer_phone_key" ON "Customer"("phone");

-- CreateIndex
CREATE UNIQUE INDEX "Customer_userId_key" ON "Customer"("userId");

-- CreateIndex
CREATE INDEX "Customer_name_idx" ON "Customer"("name");

-- CreateIndex
CREATE UNIQUE INDEX "Order_orderNumber_key" ON "Order"("orderNumber");

-- CreateIndex
CREATE INDEX "Order_orderNumber_shippingPhone_idx" ON "Order"("orderNumber", "shippingPhone");

-- CreateIndex
CREATE INDEX "Order_customerId_createdAt_idx" ON "Order"("customerId", "createdAt");

-- CreateIndex
CREATE INDEX "Order_status_createdAt_idx" ON "Order"("status", "createdAt");

-- CreateIndex
CREATE INDEX "Order_channel_createdAt_idx" ON "Order"("channel", "createdAt");

-- CreateIndex
CREATE INDEX "Order_deliveryArea_createdAt_idx" ON "Order"("deliveryArea", "createdAt");

-- CreateIndex
CREATE INDEX "Order_trackingNumber_idx" ON "Order"("trackingNumber");

-- CreateIndex
CREATE INDEX "OrderBundle_orderId_idx" ON "OrderBundle"("orderId");

-- CreateIndex
CREATE INDEX "OrderItem_orderId_idx" ON "OrderItem"("orderId");

-- CreateIndex
CREATE INDEX "OrderItem_orderBundleId_idx" ON "OrderItem"("orderBundleId");

-- CreateIndex
CREATE INDEX "OrderItem_variantId_idx" ON "OrderItem"("variantId");

-- CreateIndex
CREATE INDEX "OrderItemBatch_orderItemId_idx" ON "OrderItemBatch"("orderItemId");

-- CreateIndex
CREATE INDEX "OrderItemBatch_batchId_idx" ON "OrderItemBatch"("batchId");

-- CreateIndex
CREATE UNIQUE INDEX "OrderItemBatch_orderItemId_batchId_key" ON "OrderItemBatch"("orderItemId", "batchId");

-- CreateIndex
CREATE UNIQUE INDEX "Payment_transactionId_key" ON "Payment"("transactionId");

-- CreateIndex
CREATE INDEX "Payment_orderId_idx" ON "Payment"("orderId");

-- CreateIndex
CREATE INDEX "Payment_status_createdAt_idx" ON "Payment"("status", "createdAt");

-- CreateIndex
CREATE INDEX "Payment_holderType_holderUserId_idx" ON "Payment"("holderType", "holderUserId");

-- CreateIndex
CREATE INDEX "Payment_receivedAt_idx" ON "Payment"("receivedAt");

-- CreateIndex
CREATE INDEX "Expense_expenseDate_idx" ON "Expense"("expenseDate");

-- CreateIndex
CREATE INDEX "Expense_category_expenseDate_idx" ON "Expense"("category", "expenseDate");

-- CreateIndex
CREATE INDEX "Expense_paidByUserId_paidByType_idx" ON "Expense"("paidByUserId", "paidByType");

-- CreateIndex
CREATE INDEX "Expense_orderId_idx" ON "Expense"("orderId");

-- CreateIndex
CREATE INDEX "AuditLog_entityType_entityId_createdAt_idx" ON "AuditLog"("entityType", "entityId", "createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_actorUserId_createdAt_idx" ON "AuditLog"("actorUserId", "createdAt");

-- CreateIndex
CREATE INDEX "AuditLog_createdAt_idx" ON "AuditLog"("createdAt");

-- AddForeignKey
ALTER TABLE "ProductVariant" ADD CONSTRAINT "ProductVariant_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Batch" ADD CONSTRAINT "Batch_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "ProductVariant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Batch" ADD CONSTRAINT "Batch_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "ProductVariant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "Batch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_orderItemId_fkey" FOREIGN KEY ("orderItemId") REFERENCES "OrderItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Customer" ADD CONSTRAINT "Customer_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Order" ADD CONSTRAINT "Order_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Order" ADD CONSTRAINT "Order_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Order" ADD CONSTRAINT "Order_confirmedById_fkey" FOREIGN KEY ("confirmedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderBundle" ADD CONSTRAINT "OrderBundle_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_orderBundleId_fkey" FOREIGN KEY ("orderBundleId") REFERENCES "OrderBundle"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderItem" ADD CONSTRAINT "OrderItem_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "ProductVariant"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderItemBatch" ADD CONSTRAINT "OrderItemBatch_orderItemId_fkey" FOREIGN KEY ("orderItemId") REFERENCES "OrderItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OrderItemBatch" ADD CONSTRAINT "OrderItemBatch_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "Batch"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_holderUserId_fkey" FOREIGN KEY ("holderUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_verifiedById_fkey" FOREIGN KEY ("verifiedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_paidByUserId_fkey" FOREIGN KEY ("paidByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StoreSettings" ADD CONSTRAINT "StoreSettings_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_actorUserId_fkey" FOREIGN KEY ("actorUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Custom CHECK constraints & triggers for data integrity

-- ProductVariant: non-negative stock, reserved <= on hand, non-negative prices/thresholds
ALTER TABLE "ProductVariant"
  ADD CONSTRAINT "ProductVariant_stock_non_negative_check"
    CHECK ("stockOnHand" >= 0 AND "stockReserved" >= 0),
  ADD CONSTRAINT "ProductVariant_reserved_lte_on_hand_check"
    CHECK ("stockReserved" <= "stockOnHand"),
  ADD CONSTRAINT "ProductVariant_money_and_threshold_check"
    CHECK ("priceBdt" >= 0 AND ("costBdt" IS NULL OR "costBdt" >= 0) AND "lowStockThreshold" >= 0);

-- Batch: positive initial fill quantity and non-negative remaining quantity
ALTER TABLE "Batch"
  ADD CONSTRAINT "Batch_qty_check"
    CHECK ("initialQty" > 0 AND "remainingQty" >= 0);

-- StockMovement: every physical stock movement must reference a Batch; reserve/release touch only reservedDelta
ALTER TABLE "StockMovement"
  ADD CONSTRAINT "StockMovement_physical_requires_batch_check"
    CHECK ("type" IN ('ORDER_RESERVE', 'ORDER_RELEASE') OR "batchId" IS NOT NULL),
  ADD CONSTRAINT "StockMovement_reserve_delta_check"
    CHECK (
      ("type" IN ('ORDER_RESERVE', 'ORDER_RELEASE') AND "quantityDelta" = 0 AND "reservedDelta" <> 0)
      OR ("type" NOT IN ('ORDER_RESERVE', 'ORDER_RELEASE'))
    );

-- Canonical Bangladesh phone format (01XXXXXXXXX) across all phone columns
ALTER TABLE "User"
  ADD CONSTRAINT "User_phone_format_check"
    CHECK ("phone" IS NULL OR "phone" ~ '^01[3-9][0-9]{8}$');

ALTER TABLE "Customer"
  ADD CONSTRAINT "Customer_phone_format_check"
    CHECK ("phone" ~ '^01[3-9][0-9]{8}$');

ALTER TABLE "Order"
  ADD CONSTRAINT "Order_shippingPhone_format_check"
    CHECK ("shippingPhone" IS NULL OR "shippingPhone" ~ '^01[3-9][0-9]{8}$'),
  ADD CONSTRAINT "Order_money_non_negative_check"
    CHECK (
      "itemsSubtotalBdt" >= 0
      AND "discountBdt" >= 0
      AND "deliveryChargeBdt" >= 0
      AND "totalBdt" >= 0
      AND "advanceRequiredBdt" >= 0
    ),
  ADD CONSTRAINT "Order_total_formula_check"
    CHECK ("totalBdt" = "itemsSubtotalBdt" - "discountBdt" + "deliveryChargeBdt"),
  ADD CONSTRAINT "Order_customer_requirements_check"
    CHECK (
      (
        "channel" = 'QUICK_SALE'
        AND "deliveryArea" = 'IN_PERSON'
        AND (
          ("customerId" IS NULL AND "shippingName" IS NULL AND "shippingPhone" IS NULL)
          OR (
            "customerId" IS NOT NULL
            AND coalesce(length(trim("shippingName")), 0) > 0
            AND "shippingPhone" IS NOT NULL
          )
        )
      )
      OR (
        "channel" <> 'QUICK_SALE'
        AND "deliveryArea" <> 'IN_PERSON'
        AND "customerId" IS NOT NULL
        AND coalesce(length(trim("shippingName")), 0) > 0
        AND "shippingPhone" IS NOT NULL
        AND coalesce(length(trim("shippingAddress")), 0) > 0
      )
    );

-- OrderBundle: non-negative bundle price
ALTER TABLE "OrderBundle"
  ADD CONSTRAINT "OrderBundle_price_non_negative_check"
    CHECK ("bundlePriceBdt" >= 0);

-- OrderItem: positive quantity, consistent pricing by itemType
ALTER TABLE "OrderItem"
  ADD CONSTRAINT "OrderItem_qty_and_money_check"
    CHECK (
      "quantity" > 0
      AND "unitPriceBdt" >= 0
      AND "lineTotalBdt" >= 0
      AND ("unitCostBdt" IS NULL OR "unitCostBdt" >= 0)
    ),
  ADD CONSTRAINT "OrderItem_type_pricing_check"
    CHECK (
      ("itemType" = 'STANDARD' AND "lineTotalBdt" = "unitPriceBdt" * "quantity")
      OR ("itemType" IN ('BUNDLE_ITEM', 'FREE_TESTER') AND "unitPriceBdt" = 0 AND "lineTotalBdt" = 0)
    ),
  ADD CONSTRAINT "OrderItem_bundle_link_check"
    CHECK (
      ("itemType" = 'BUNDLE_ITEM' AND "orderBundleId" IS NOT NULL)
      OR ("itemType" IN ('STANDARD', 'FREE_TESTER') AND "orderBundleId" IS NULL)
    );

-- OrderItemBatch: positive batch allocation, return counts within allocated quantity
ALTER TABLE "OrderItemBatch"
  ADD CONSTRAINT "OrderItemBatch_qty_check"
    CHECK (
      "quantity" > 0
      AND "restockedQty" >= 0
      AND "writtenOffQty" >= 0
      AND ("restockedQty" + "writtenOffQty") <= "quantity"
    );

-- Payment: positive amount, normalized uppercase transactionId, canonical sender phone, partner attribution
ALTER TABLE "Payment"
  ADD CONSTRAINT "Payment_amount_positive_check"
    CHECK ("amountBdt" > 0),
  ADD CONSTRAINT "Payment_transactionId_normalized_check"
    CHECK (
      "transactionId" IS NULL
      OR (length(trim("transactionId")) > 0 AND "transactionId" = upper(trim("transactionId")))
    ),
  ADD CONSTRAINT "Payment_senderNumber_format_check"
    CHECK ("senderNumber" IS NULL OR "senderNumber" ~ '^01[3-9][0-9]{8}$'),
  ADD CONSTRAINT "Payment_partner_holder_check"
    CHECK (
      "holderType" <> 'PARTNER'
      OR "status" IN ('PENDING_VERIFICATION', 'REJECTED')
      OR "holderUserId" IS NOT NULL
    );

-- Enforce that any DUE_FROM_CUSTOMER payment belongs to an order with customer, name, and phone
CREATE OR REPLACE FUNCTION enforce_due_sale_requires_customer()
RETURNS TRIGGER AS $$
BEGIN
  IF NEW."status" = 'DUE_FROM_CUSTOMER' THEN
    IF NOT EXISTS (
      SELECT 1
      FROM "Order" o
      WHERE o."id" = NEW."orderId"
        AND o."customerId" IS NOT NULL
        AND coalesce(length(trim(o."shippingName")), 0) > 0
        AND o."shippingPhone" IS NOT NULL
    ) THEN
      RAISE EXCEPTION 'Due sales require a customer with name and phone on the order';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "Payment_due_sale_requires_customer_trigger"
  BEFORE INSERT OR UPDATE ON "Payment"
  FOR EACH ROW
  EXECUTE FUNCTION enforce_due_sale_requires_customer();

-- Expense: positive amount
ALTER TABLE "Expense"
  ADD CONSTRAINT "Expense_amount_positive_check"
    CHECK ("amountBdt" > 0);

-- StoreSettings: enforce singleton row (id = 1) and valid bounds
ALTER TABLE "StoreSettings"
  ADD CONSTRAINT "StoreSettings_singleton_and_bounds_check"
    CHECK (
      "id" = 1
      AND "deliveryInsideDhakaBdt" >= 0
      AND "deliveryOutsideDhakaBdt" >= 0
      AND "bundle3x15mlPriceBdt" >= 0
      AND "bundle3x30mlPriceBdt" >= 0
      AND "minStandaloneTesters" >= 1
      AND "freeTesterEvery15mlCount" >= 1
    );
