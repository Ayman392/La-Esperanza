import { createHash, randomBytes } from "node:crypto";
import { prisma } from "../db/prisma.js";
import {
  Prisma,
  type MoneyHolderType,
  type OrderStatus,
  type PaymentStatus,
  type StoreSettings,
  type VariantSize,
} from "../generated/prisma/client.js";
import { tryNormalizeBdPhone } from "../lib/normalize.js";
import {
  firePublicProductsRevalidate,
  type PublicProductsRevalidator,
} from "../lib/revalidate-client.js";
import { VARIANT_SIZE_ORDER } from "../products/product-schemas.js";
import {
  aggregateOrderVariantQuantities,
  computeOrderPricing,
  OrderDomainError,
  type PricedVariantRecord,
} from "./order-pricing.js";
import type {
  AdminCreateOrderInput,
  AdminListOrdersQuery,
  AdminRecordPaymentInput,
  AdminReturnInspectInput,
  AdminUpdateOrderNotesInput,
  AdminUpdateOrderStatusInput,
  PublicCreateOrderInput,
  PublicTrackOrderQuery,
  SettlePaymentInput,
  VerifyPaymentInput,
} from "./order-schemas.js";

// 32 unambiguous uppercase chars (no 0/O/1/I) so byte % 32 has zero modulo bias
const ORDER_CODE_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";

export const ALLOWED_NEXT_STATUSES: Record<
  OrderStatus,
  readonly OrderStatus[]
> = {
  NEW: ["CONFIRMED", "CANCELLED"],
  CONFIRMED: ["PACKED", "CANCELLED"],
  PACKED: ["SENT_TO_PATHAO", "CANCELLED"],
  SENT_TO_PATHAO: ["DELIVERED", "RETURNED"],
  DELIVERED: ["RETURNED"],
  CANCELLED: [],
  RETURNED: [],
};

export type DerivedPaymentStatus =
  | "UNPAID"
  | "PENDING_VERIFICATION"
  | "PARTIALLY_PAID"
  | "PAID"
  | "DUE_FROM_COURIER"
  | "DUE_FROM_CUSTOMER"
  | "REFUNDED";

export interface OrderPaymentSummaryDto {
  paidBdt: number;
  pendingVerificationBdt: number;
  dueFromCourierBdt: number;
  dueFromCustomerBdt: number;
  refundedBdt: number;
  remainingBdt: number;
  overallStatus: DerivedPaymentStatus;
}

export interface OrderServiceOptions {
  revalidatePublicProducts?: PublicProductsRevalidator | undefined;
}

const DEFAULT_STORE_SETTINGS_FALLBACK: StoreSettings = {
  id: 1,
  deliveryInsideDhakaBdt: 60,
  deliveryOutsideDhakaBdt: 120,
  requireAdvanceOutsideDhaka: true,
  bkashNumber: null,
  bkashAccountType: "PERSONAL",
  nagadNumber: null,
  nagadAccountType: "PERSONAL",
  bundle3x15mlPriceBdt: 1099,
  bundle3x30mlPriceBdt: 1999,
  minStandaloneTesters: 3,
  freeTesterOn3x15mlEnabled: true,
  freeTesterEvery15mlCount: 3,
  freeTesterAppliesToBundle: true,
  updatedById: null,
  updatedAt: new Date(0),
};

function generateDhakaOrderNumber(now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Dhaka",
    year: "2-digit",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);

  const yy = parts.find((p) => p.type === "year")?.value ?? "00";
  const mm = parts.find((p) => p.type === "month")?.value ?? "01";
  const dd = parts.find((p) => p.type === "day")?.value ?? "01";

  const bytes = randomBytes(4);
  let suffix = "";
  for (let i = 0; i < 4; i += 1) {
    suffix += ORDER_CODE_ALPHABET[(bytes[i] ?? 0) % 32];
  }

  return `LE-${yy}${mm}${dd}-${suffix}`;
}

function stableCanonicalJson(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableCanonicalJson(item)).join(",")}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => a.localeCompare(b));
  return `{${entries
    .map(([k, v]) => `${JSON.stringify(k)}:${stableCanonicalJson(v)}`)
    .join(",")}}`;
}

function computeIdempotencyHash(canonicalPayload: Record<string, unknown>): string {
  return createHash("sha256")
    .update(stableCanonicalJson(canonicalPayload))
    .digest("hex");
}

function isUniqueConstraintOn(err: unknown, fieldHint: string): boolean {
  if (!(err instanceof Prisma.PrismaClientKnownRequestError)) {
    return false;
  }
  if (err.code !== "P2002") return false;
  const serializedMeta = err.meta ? JSON.stringify(err.meta) : "";
  return (
    serializedMeta.includes(fieldHint) || err.message.includes(fieldHint)
  );
}

function formatShippingAddress(shipping: PublicCreateOrderInput["shipping"]): string {
  return [
    shipping.address.trim(),
    shipping.thana.trim(),
    shipping.district.trim(),
    shipping.postCode?.trim(),
  ]
    .filter((part): part is string => Boolean(part && part.length > 0))
    .join(", ");
}

function computePaymentSummary(
  totalBdt: number,
  payments: ReadonlyArray<{ status: PaymentStatus; amountBdt: number }>,
): OrderPaymentSummaryDto {
  let paidBdt = 0;
  let pendingVerificationBdt = 0;
  let dueFromCourierBdt = 0;
  let dueFromCustomerBdt = 0;
  let refundedBdt = 0;

  for (const p of payments) {
    switch (p.status) {
      case "VERIFIED":
        paidBdt += p.amountBdt;
        break;
      case "PENDING_VERIFICATION":
        pendingVerificationBdt += p.amountBdt;
        break;
      case "DUE_FROM_COURIER":
        dueFromCourierBdt += p.amountBdt;
        break;
      case "DUE_FROM_CUSTOMER":
        dueFromCustomerBdt += p.amountBdt;
        break;
      case "REFUNDED":
        refundedBdt += p.amountBdt;
        break;
      case "REJECTED":
        break;
    }
  }

  const remainingBdt = Math.max(0, totalBdt - paidBdt);

  let overallStatus: DerivedPaymentStatus;
  if (refundedBdt > 0 && paidBdt <= refundedBdt) {
    overallStatus = "REFUNDED";
  } else if (pendingVerificationBdt > 0) {
    overallStatus = "PENDING_VERIFICATION";
  } else if (paidBdt >= totalBdt && totalBdt > 0) {
    overallStatus = "PAID";
  } else if (dueFromCustomerBdt > 0) {
    overallStatus = "DUE_FROM_CUSTOMER";
  } else if (dueFromCourierBdt > 0) {
    overallStatus = "DUE_FROM_COURIER";
  } else if (paidBdt > 0) {
    overallStatus = "PARTIALLY_PAID";
  } else {
    overallStatus = "UNPAID";
  }

  return {
    paidBdt,
    pendingVerificationBdt,
    dueFromCourierBdt,
    dueFromCustomerBdt,
    refundedBdt,
    remainingBdt,
    overallStatus,
  };
}

async function loadStoreSettingsInTx(
  tx: Prisma.TransactionClient,
): Promise<StoreSettings> {
  const settings = await tx.storeSettings.findUnique({ where: { id: 1 } });
  return settings ?? DEFAULT_STORE_SETTINGS_FALLBACK;
}

async function lockVariantsForUpdate(
  tx: Prisma.TransactionClient,
  sortedVariantIds: string[],
): Promise<Map<string, PricedVariantRecord>> {
  if (sortedVariantIds.length === 0) {
    return new Map();
  }

  const rows = await tx.$queryRaw<
    Array<{
      id: string;
      productId: string;
      sizeType: VariantSize;
      sizeLabel: string;
      priceBdt: number;
      costBdt: number | null;
      stockOnHand: number;
      stockReserved: number;
      isActive: boolean;
      productName: string;
      productIsActive: boolean;
    }>
  >`
    SELECT
      v."id",
      v."productId",
      v."sizeType",
      v."sizeLabel",
      v."priceBdt",
      v."costBdt",
      v."stockOnHand",
      v."stockReserved",
      v."isActive",
      p."name" AS "productName",
      p."isActive" AS "productIsActive"
    FROM "ProductVariant" v
    INNER JOIN "Product" p ON p."id" = v."productId"
    WHERE v."id" = ANY(${sortedVariantIds}::text[])
    ORDER BY v."id" ASC
    FOR UPDATE OF v
  `;

  return new Map(rows.map((r) => [r.id, r]));
}

async function verifyBatchCapacityCoversReservation(
  tx: Prisma.TransactionClient,
  sortedVariantIds: string[],
  variantsById: Map<string, PricedVariantRecord>,
  aggregatedVariantQty: Map<string, number>,
  exposeExactStock: boolean,
): Promise<void> {
  const batchSums = await tx.$queryRaw<
    Array<{ variantId: string; remainingTotal: number }>
  >`
    SELECT "variantId", COALESCE(SUM("remainingQty"), 0)::int AS "remainingTotal"
    FROM "Batch"
    WHERE "variantId" = ANY(${sortedVariantIds}::text[])
      AND "remainingQty" > 0
    GROUP BY "variantId"
  `;

  const remainingByVariant = new Map(
    batchSums.map((row) => [row.variantId, row.remainingTotal]),
  );

  for (const variantId of sortedVariantIds) {
    const variant = variantsById.get(variantId);
    const requested = aggregatedVariantQty.get(variantId) ?? 0;
    if (!variant) {
      throw new OrderDomainError(
        400,
        "VARIANT_UNAVAILABLE",
        "Selected perfume size was not found.",
      );
    }

    const available = variant.stockOnHand - variant.stockReserved;
    const batchTotal = remainingByVariant.get(variantId) ?? 0;
    const batchAvailable = batchTotal - variant.stockReserved;

    if (available < requested || batchAvailable < requested) {
      const label = `${variant.productName} (${variant.sizeLabel})`;
      throw new OrderDomainError(
        409,
        "INSUFFICIENT_STOCK",
        exposeExactStock
          ? `Insufficient stock for ${label}. Available: ${Math.max(0, Math.min(available, batchAvailable))}, requested: ${requested}.`
          : `${label} does not have enough stock available right now.`,
      );
    }
  }
}

async function requireActiveOwnerPartner(
  tx: Prisma.TransactionClient,
  partnerId: string,
): Promise<{ id: string; name: string }> {
  const user = await tx.user.findUnique({
    where: { id: partnerId },
    select: { id: true, name: true, role: true, isActive: true },
  });

  if (!user || user.role !== "OWNER" || !user.isActive) {
    throw new OrderDomainError(
      400,
      "INVALID_PARTNER",
      "Selected partner must be an active Owner account.",
    );
  }

  return { id: user.id, name: user.name };
}

interface LockedBatchRow {
  id: string;
  batchNumber: string;
  variantId: string;
  remainingQty: number;
  filledAt: Date;
}

async function lockActiveBatchesForVariants(
  tx: Prisma.TransactionClient,
  sortedVariantIds: string[],
): Promise<Map<string, LockedBatchRow[]>> {
  if (sortedVariantIds.length === 0) return new Map();

  const rows = await tx.$queryRaw<LockedBatchRow[]>`
    SELECT "id", "batchNumber", "variantId", "remainingQty", "filledAt"
    FROM "Batch"
    WHERE "variantId" = ANY(${sortedVariantIds}::text[])
      AND "remainingQty" > 0
    ORDER BY "variantId" ASC, "filledAt" ASC, "createdAt" ASC, "id" ASC
    FOR UPDATE
  `;

  const map = new Map<string, LockedBatchRow[]>();
  for (const row of rows) {
    const list = map.get(row.variantId);
    if (list) list.push(row);
    else map.set(row.variantId, [row]);
  }
  return map;
}

function allocateFifoForItem(
  variantBatches: LockedBatchRow[],
  quantityNeeded: number,
  itemLabel: string,
): Array<{ batchId: string; quantity: number }> {
  const allocations: Array<{ batchId: string; quantity: number }> = [];
  let remaining = quantityNeeded;

  for (const batch of variantBatches) {
    if (remaining <= 0) break;
    if (batch.remainingQty <= 0) continue;

    const take = Math.min(batch.remainingQty, remaining);
    batch.remainingQty -= take;
    remaining -= take;
    allocations.push({ batchId: batch.id, quantity: take });
  }

  if (remaining > 0) {
    throw new OrderDomainError(
      409,
      "INSUFFICIENT_BATCH_STOCK",
      `Not enough remaining batch stock to fulfill ${itemLabel}.`,
    );
  }

  return allocations;
}

const PUBLIC_CONFIRMATION_INCLUDE = {
  bundles: {
    orderBy: { createdAt: "asc" as const },
    include: {
      items: {
        orderBy: { createdAt: "asc" as const },
        select: {
          productNameSnapshot: true,
          sizeLabelSnapshot: true,
          quantity: true,
        },
      },
    },
  },
  items: {
    where: { itemType: { in: ["STANDARD", "FREE_TESTER"] as const } },
    orderBy: { createdAt: "asc" as const },
    select: {
      itemType: true,
      productNameSnapshot: true,
      sizeLabelSnapshot: true,
      quantity: true,
      unitPriceBdt: true,
      lineTotalBdt: true,
    },
  },
  payments: {
    orderBy: { createdAt: "asc" as const },
    select: {
      method: true,
      purpose: true,
      status: true,
      amountBdt: true,
      senderNumber: true,
      transactionId: true,
    },
  },
} satisfies Prisma.OrderInclude;

type PublicConfirmationOrderRecord = Prisma.OrderGetPayload<{
  include: typeof PUBLIC_CONFIRMATION_INCLUDE;
}>;

export interface PublicOrderConfirmationDto {
  replayed: boolean;
  order: {
    orderNumber: string;
    status: OrderStatus;
    createdAt: string;
    deliveryArea: "INSIDE_DHAKA" | "OUTSIDE_DHAKA";
    shipping: {
      name: string;
      phone: string;
      address: string;
    };
    bundles: Array<{
      bundleType: "PICK_3_15ML" | "PICK_3_30ML";
      bundleTitle: string;
      bundlePriceBdt: number;
      items: Array<{
        productName: string;
        sizeLabel: string;
        quantity: number;
      }>;
    }>;
    items: Array<{
      itemType: "STANDARD" | "FREE_TESTER";
      productName: string;
      sizeLabel: string;
      quantity: number;
      unitPriceBdt: number;
      lineTotalBdt: number;
    }>;
    pricing: {
      itemsSubtotalBdt: number;
      discountBdt: number;
      deliveryChargeBdt: number;
      totalBdt: number;
      advanceRequiredBdt: number;
      amountDueNowBdt: number;
      amountOnDeliveryBdt: number;
    };
    payment: {
      method: "BKASH" | "NAGAD" | "COD";
      walletProvider: "BKASH" | "NAGAD" | null;
      timing: "FULL" | "ADVANCE_DELIVERY" | "ON_DELIVERY";
      status: "PENDING_VERIFICATION" | "PAY_ON_DELIVERY";
      amountSubmittedBdt: number;
      senderNumber: string | null;
      transactionId: string | null;
    };
  };
}

function toPublicConfirmationDto(
  record: PublicConfirmationOrderRecord,
  replayed: boolean,
): PublicOrderConfirmationDto {
  const firstPayment = record.payments[0] ?? null;

  let paymentBlock: PublicOrderConfirmationDto["order"]["payment"];
  let amountDueNowBdt = 0;
  let amountOnDeliveryBdt = record.totalBdt;

  if (!firstPayment) {
    paymentBlock = {
      method: "COD",
      walletProvider: null,
      timing: "ON_DELIVERY",
      status: "PAY_ON_DELIVERY",
      amountSubmittedBdt: 0,
      senderNumber: null,
      transactionId: null,
    };
  } else {
    const walletProvider =
      firstPayment.method === "BKASH" || firstPayment.method === "NAGAD"
        ? firstPayment.method
        : null;
    const isAdvance = firstPayment.purpose === "ADVANCE_DELIVERY";
    amountDueNowBdt = firstPayment.amountBdt;
    amountOnDeliveryBdt = Math.max(0, record.totalBdt - firstPayment.amountBdt);

    paymentBlock = {
      method:
        isAdvance && record.advanceRequiredBdt > 0
          ? (walletProvider ?? "COD")
          : (walletProvider ?? "COD"),
      walletProvider,
      timing: isAdvance ? "ADVANCE_DELIVERY" : "FULL",
      status: "PENDING_VERIFICATION",
      amountSubmittedBdt: firstPayment.amountBdt,
      senderNumber: firstPayment.senderNumber,
      transactionId: firstPayment.transactionId,
    };
  }

  return {
    replayed,
    order: {
      orderNumber: record.orderNumber,
      status: record.status,
      createdAt: record.createdAt.toISOString(),
      deliveryArea:
        record.deliveryArea === "OUTSIDE_DHAKA"
          ? "OUTSIDE_DHAKA"
          : "INSIDE_DHAKA",
      shipping: {
        name: record.shippingName ?? "",
        phone: record.shippingPhone ?? "",
        address: record.shippingAddress ?? "",
      },
      bundles: record.bundles.map((bundle) => ({
        bundleType: bundle.bundleType,
        bundleTitle: bundle.bundleTitle,
        bundlePriceBdt: bundle.bundlePriceBdt,
        items: bundle.items.map((item) => ({
          productName: item.productNameSnapshot,
          sizeLabel: item.sizeLabelSnapshot,
          quantity: item.quantity,
        })),
      })),
      items: record.items.map((item) => ({
        itemType:
          item.itemType === "FREE_TESTER" ? "FREE_TESTER" : "STANDARD",
        productName: item.productNameSnapshot,
        sizeLabel: item.sizeLabelSnapshot,
        quantity: item.quantity,
        unitPriceBdt: item.unitPriceBdt,
        lineTotalBdt: item.lineTotalBdt,
      })),
      pricing: {
        itemsSubtotalBdt: record.itemsSubtotalBdt,
        discountBdt: record.discountBdt,
        deliveryChargeBdt: record.deliveryChargeBdt,
        totalBdt: record.totalBdt,
        advanceRequiredBdt: record.advanceRequiredBdt,
        amountDueNowBdt,
        amountOnDeliveryBdt,
      },
      payment: paymentBlock,
    },
  };
}

function buildPublicOrderCanonicalPayload(
  input: PublicCreateOrderInput,
): Record<string, unknown> {
  return {
    op: "PUBLIC_ORDER_CREATE",
    shipping: {
      firstName: input.shipping.firstName,
      lastName: input.shipping.lastName,
      phone: input.shipping.phone,
      email: input.shipping.email?.toLowerCase() ?? null,
      address: input.shipping.address,
      district: input.shipping.district,
      thana: input.shipping.thana,
      postCode: input.shipping.postCode ?? null,
    },
    deliveryArea: input.deliveryArea,
    items: [...input.items].sort((a, b) =>
      a.variantId.localeCompare(b.variantId),
    ),
    bundles: input.bundles.map((b) => ({
      bundleType: b.bundleType,
      items: [...b.items].sort((a, bItem) =>
        a.variantId.localeCompare(bItem.variantId),
      ),
    })),
    freeTesters: [...input.freeTesters].sort((a, b) =>
      a.variantId.localeCompare(b.variantId),
    ),
    payment: input.payment,
    customerNote: input.customerNote ?? null,
  };
}

async function resolvePublicIdempotentOrder(
  idempotencyKey: string,
  expectedHash: string,
): Promise<PublicOrderConfirmationDto | null> {
  const existing = await prisma.order.findUnique({
    where: { idempotencyKey },
    include: PUBLIC_CONFIRMATION_INCLUDE,
  });

  if (!existing) return null;

  if (!existing.idempotencyHash || existing.idempotencyHash !== expectedHash) {
    throw new OrderDomainError(
      409,
      "IDEMPOTENCY_KEY_CONFLICT",
      "This idempotency key was already used with different order details.",
    );
  }

  return toPublicConfirmationDto(existing, true);
}

/**
 * Public storefront checkout (POST /api/orders).
 */
export async function createPublicOrder(
  input: PublicCreateOrderInput,
  options?: OrderServiceOptions,
): Promise<PublicOrderConfirmationDto> {
  const payloadHash = computeIdempotencyHash(
    buildPublicOrderCanonicalPayload(input),
  );

  const preExisting = await resolvePublicIdempotentOrder(
    input.idempotencyKey,
    payloadHash,
  );
  if (preExisting) {
    return preExisting;
  }

  const { sortedVariantIds } = aggregateOrderVariantQuantities({
    items: input.items,
    bundles: input.bundles,
    freeTesters: input.freeTesters,
  });

  const shippingName = `${input.shipping.firstName} ${input.shipping.lastName}`.trim();
  const shippingPhone = input.shipping.phone;
  const shippingAddress = formatShippingAddress(input.shipping);

  const maxOrderNumberAttempts = 5;

  for (let attempt = 1; attempt <= maxOrderNumberAttempts; attempt += 1) {
    try {
      const result = await prisma.$transaction(async (tx) => {
        const settings = await loadStoreSettingsInTx(tx);
        const variantsById = await lockVariantsForUpdate(tx, sortedVariantIds);

        const pricing = computeOrderPricing({
          items: input.items,
          bundles: input.bundles,
          freeTesters: input.freeTesters,
          deliveryArea: input.deliveryArea,
          settings,
          variantsById,
          enforceMinStandaloneTesters: true,
        });

        // Enforce Outside-Dhaka advance delivery payment strictly on the server
        if (
          pricing.advanceRequiredBdt > 0 &&
          input.payment.timing === "ON_DELIVERY"
        ) {
          throw new OrderDomainError(
            400,
            "ADVANCE_PAYMENT_REQUIRED",
            `Outside Dhaka orders require paying the ৳${pricing.advanceRequiredBdt} delivery charge in advance via bKash or Nagad.`,
          );
        }

        await verifyBatchCapacityCoversReservation(
          tx,
          pricing.sortedVariantIds,
          variantsById,
          pricing.aggregatedVariantQty,
          false,
        );

        // Customer upsert — preserve existing admin-saved name, notes, and non-blank defaults
        const existingCustomer = await tx.customer.findUnique({
          where: { phone: shippingPhone },
          select: {
            id: true,
            defaultAddress: true,
            defaultArea: true,
          },
        });

        let customerId: string;
        if (existingCustomer) {
          customerId = existingCustomer.id;
          const updates: Prisma.CustomerUpdateInput = {};
          if (!existingCustomer.defaultAddress?.trim()) {
            updates.defaultAddress = shippingAddress;
          }
          if (!existingCustomer.defaultArea) {
            updates.defaultArea = input.deliveryArea;
          }
          if (Object.keys(updates).length > 0) {
            await tx.customer.update({
              where: { id: customerId },
              data: updates,
            });
          }
        } else {
          const createdCustomer = await tx.customer.create({
            data: {
              phone: shippingPhone,
              name: shippingName,
              defaultAddress: shippingAddress,
              defaultArea: input.deliveryArea,
            },
            select: { id: true },
          });
          customerId = createdCustomer.id;
        }

        // Reserve stock atomically and detect availability flip (>0 -> 0)
        let stockAvailabilityChanged = false;
        for (const variantId of pricing.sortedVariantIds) {
          const variant = variantsById.get(variantId)!;
          const reserveQty = pricing.aggregatedVariantQty.get(variantId) ?? 0;
          const beforeAvailable = variant.stockOnHand - variant.stockReserved;
          const afterAvailable = beforeAvailable - reserveQty;

          if ((beforeAvailable > 0) !== (afterAvailable > 0)) {
            stockAvailabilityChanged = true;
          }

          await tx.productVariant.update({
            where: { id: variantId },
            data: { stockReserved: variant.stockReserved + reserveQty },
          });
        }

        const orderNumber = generateDhakaOrderNumber();

        const createdOrder = await tx.order.create({
          data: {
            orderNumber,
            customerId,
            channel: "WEBSITE",
            status: "NEW",
            deliveryArea: input.deliveryArea,
            shippingName,
            shippingPhone,
            shippingAddress,
            itemsSubtotalBdt: pricing.itemsSubtotalBdt,
            discountBdt: pricing.discountBdt,
            deliveryChargeBdt: pricing.deliveryChargeBdt,
            totalBdt: pricing.totalBdt,
            advanceRequiredBdt: pricing.advanceRequiredBdt,
            customerNote: input.customerNote ?? null,
            idempotencyKey: input.idempotencyKey,
            idempotencyHash: payloadHash,
          },
          select: { id: true },
        });

        // Create standard items + reserve movements
        for (const line of pricing.standardItems) {
          const orderItem = await tx.orderItem.create({
            data: {
              orderId: createdOrder.id,
              variantId: line.variantId,
              itemType: "STANDARD",
              productNameSnapshot: line.productNameSnapshot,
              sizeLabelSnapshot: line.sizeLabelSnapshot,
              quantity: line.quantity,
              unitPriceBdt: line.unitPriceBdt,
              lineTotalBdt: line.lineTotalBdt,
              unitCostBdt: line.unitCostBdt,
            },
            select: { id: true },
          });

          await tx.stockMovement.create({
            data: {
              variantId: line.variantId,
              orderId: createdOrder.id,
              orderItemId: orderItem.id,
              type: "ORDER_RESERVE",
              quantityDelta: 0,
              reservedDelta: line.quantity,
              reason: `Reserved for order ${orderNumber}`,
            },
          });
        }

        // Create bundles + bundle items + reserve movements
        for (const bundle of pricing.bundles) {
          const orderBundle = await tx.orderBundle.create({
            data: {
              orderId: createdOrder.id,
              bundleType: bundle.bundleType,
              bundleTitle: bundle.bundleTitle,
              bundlePriceBdt: bundle.bundlePriceBdt,
            },
            select: { id: true },
          });

          for (const item of bundle.items) {
            const orderItem = await tx.orderItem.create({
              data: {
                orderId: createdOrder.id,
                orderBundleId: orderBundle.id,
                variantId: item.variantId,
                itemType: "BUNDLE_ITEM",
                productNameSnapshot: item.productNameSnapshot,
                sizeLabelSnapshot: item.sizeLabelSnapshot,
                quantity: item.quantity,
                unitPriceBdt: 0,
                lineTotalBdt: 0,
                unitCostBdt: item.unitCostBdt,
              },
              select: { id: true },
            });

            await tx.stockMovement.create({
              data: {
                variantId: item.variantId,
                orderId: createdOrder.id,
                orderItemId: orderItem.id,
                type: "ORDER_RESERVE",
                quantityDelta: 0,
                reservedDelta: item.quantity,
                reason: `Reserved (${bundle.bundleTitle}) for order ${orderNumber}`,
              },
            });
          }
        }

        // Create free testers + reserve movements
        for (const tester of pricing.freeTesters) {
          const orderItem = await tx.orderItem.create({
            data: {
              orderId: createdOrder.id,
              variantId: tester.variantId,
              itemType: "FREE_TESTER",
              productNameSnapshot: tester.productNameSnapshot,
              sizeLabelSnapshot: tester.sizeLabelSnapshot,
              quantity: tester.quantity,
              unitPriceBdt: 0,
              lineTotalBdt: 0,
              unitCostBdt: tester.unitCostBdt,
            },
            select: { id: true },
          });

          await tx.stockMovement.create({
            data: {
              variantId: tester.variantId,
              orderId: createdOrder.id,
              orderItemId: orderItem.id,
              type: "ORDER_RESERVE",
              quantityDelta: 0,
              reservedDelta: tester.quantity,
              reason: `Reserved free tester for order ${orderNumber}`,
            },
          });
        }

        // Create PENDING_VERIFICATION payment whenever wallet transfer is submitted
        if (input.payment.timing !== "ON_DELIVERY") {
          const amountBdt =
            input.payment.timing === "ADVANCE_DELIVERY"
              ? pricing.deliveryChargeBdt
              : pricing.totalBdt;

          if (amountBdt <= 0) {
            throw new OrderDomainError(
              400,
              "INVALID_PAYMENT_AMOUNT",
              "Wallet transfer amount must be greater than zero.",
            );
          }

          await tx.payment.create({
            data: {
              orderId: createdOrder.id,
              method: input.payment.walletProvider!,
              purpose:
                input.payment.timing === "ADVANCE_DELIVERY"
                  ? "ADVANCE_DELIVERY"
                  : "ORDER_PAYMENT",
              status: "PENDING_VERIFICATION",
              amountBdt,
              transactionId: input.payment.transactionId,
              senderNumber: input.payment.senderNumber,
              holderType: "PARTNER",
              holderUserId: null,
              verifiedById: null,
              verifiedAt: null,
            },
          });
        }

        const fullOrder = await tx.order.findUniqueOrThrow({
          where: { id: createdOrder.id },
          include: PUBLIC_CONFIRMATION_INCLUDE,
        });

        return {
          confirmation: toPublicConfirmationDto(fullOrder, false),
          stockAvailabilityChanged,
        };
      });

      if (result.stockAvailabilityChanged) {
        firePublicProductsRevalidate(options?.revalidatePublicProducts);
      }

      return result.confirmation;
    } catch (err) {
      if (isUniqueConstraintOn(err, "idempotencyKey")) {
        const replay = await resolvePublicIdempotentOrder(
          input.idempotencyKey,
          payloadHash,
        );
        if (replay) return replay;
      }
      if (isUniqueConstraintOn(err, "transactionId")) {
        throw new OrderDomainError(
          409,
          "DUPLICATE_TRANSACTION_ID",
          "This transaction ID has already been used for another order.",
        );
      }
      if (
        isUniqueConstraintOn(err, "orderNumber") &&
        attempt < maxOrderNumberAttempts
      ) {
        continue;
      }
      throw err;
    }
  }

  throw new OrderDomainError(
    500,
    "ORDER_NUMBER_GENERATION_FAILED",
    "Could not generate a unique order number. Please try again.",
  );
}

/**
 * Public order tracking (GET /api/orders/track?orderNumber=...&phone=...).
 * Returns minimal status only; identical 404 for unknown order or phone mismatch.
 */
export async function trackPublicOrder(query: PublicTrackOrderQuery) {
  const order = await prisma.order.findFirst({
    where: {
      orderNumber: query.orderNumber,
      shippingPhone: query.phone,
    },
    select: {
      orderNumber: true,
      status: true,
      deliveryArea: true,
      totalBdt: true,
      courierName: true,
      trackingNumber: true,
      createdAt: true,
      confirmedAt: true,
      packedAt: true,
      dispatchedAt: true,
      deliveredAt: true,
      cancelledAt: true,
      returnedAt: true,
      items: {
        orderBy: { createdAt: "asc" },
        select: {
          itemType: true,
          productNameSnapshot: true,
          sizeLabelSnapshot: true,
          quantity: true,
        },
      },
      payments: {
        select: {
          status: true,
          amountBdt: true,
        },
      },
    },
  });

  if (!order) {
    throw new OrderDomainError(
      404,
      "ORDER_NOT_FOUND",
      "No order found matching that order number and phone number.",
    );
  }

  const paymentSummary = computePaymentSummary(order.totalBdt, order.payments);

  return {
    order: {
      orderNumber: order.orderNumber,
      status: order.status,
      deliveryArea: order.deliveryArea,
      totalBdt: order.totalBdt,
      courierName: order.courierName,
      trackingNumber: order.trackingNumber,
      paymentStatus: paymentSummary.overallStatus,
      timestamps: {
        createdAt: order.createdAt.toISOString(),
        confirmedAt: order.confirmedAt?.toISOString() ?? null,
        packedAt: order.packedAt?.toISOString() ?? null,
        dispatchedAt: order.dispatchedAt?.toISOString() ?? null,
        deliveredAt: order.deliveredAt?.toISOString() ?? null,
        cancelledAt: order.cancelledAt?.toISOString() ?? null,
        returnedAt: order.returnedAt?.toISOString() ?? null,
      },
      items: order.items.map((item) => ({
        itemType: item.itemType,
        productName: item.productNameSnapshot,
        sizeLabel: item.sizeLabelSnapshot,
        quantity: item.quantity,
      })),
    },
  };
}

// ---------------------------------------------------------------------------
// Owner-Only Admin Order Services
// ---------------------------------------------------------------------------

const ADMIN_ORDER_DETAIL_INCLUDE = {
  customer: {
    select: {
      id: true,
      name: true,
      phone: true,
      defaultAddress: true,
      defaultArea: true,
      notes: true,
    },
  },
  createdBy: { select: { id: true, name: true } },
  confirmedBy: { select: { id: true, name: true } },
  bundles: {
    orderBy: { createdAt: "asc" as const },
    select: {
      id: true,
      bundleType: true,
      bundleTitle: true,
      bundlePriceBdt: true,
    },
  },
  items: {
    orderBy: { createdAt: "asc" as const },
    include: {
      variant: {
        select: {
          id: true,
          sku: true,
          sizeType: true,
          stockOnHand: true,
          stockReserved: true,
        },
      },
      batches: {
        orderBy: { createdAt: "asc" as const },
        include: {
          batch: {
            select: {
              id: true,
              batchNumber: true,
              remainingQty: true,
              filledAt: true,
            },
          },
        },
      },
    },
  },
  payments: {
    orderBy: { createdAt: "asc" as const },
    include: {
      holderUser: { select: { id: true, name: true } },
      verifiedBy: { select: { id: true, name: true } },
    },
  },
  stockMovements: {
    orderBy: { createdAt: "desc" as const },
    take: 50,
    include: {
      variant: {
        select: {
          sku: true,
          sizeLabel: true,
          product: { select: { name: true } },
        },
      },
      batch: { select: { batchNumber: true } },
      createdBy: { select: { name: true } },
    },
  },
} satisfies Prisma.OrderInclude;

type AdminOrderDetailRecord = Prisma.OrderGetPayload<{
  include: typeof ADMIN_ORDER_DETAIL_INCLUDE;
}>;

function toAdminOrderDetailDto(
  record: AdminOrderDetailRecord,
  partners: Array<{ id: string; name: string }>,
  auditLogs: Array<{
    id: string;
    action: string;
    reason: string | null;
    actorName: string | null;
    createdAt: string;
  }>,
  suggestedBatchesByVariant: Map<
    string,
    Array<{ id: string; batchNumber: string; remainingQty: number; filledAt: string }>
  >,
) {
  const paymentSummary = computePaymentSummary(record.totalBdt, record.payments);

  return {
    id: record.id,
    orderNumber: record.orderNumber,
    channel: record.channel,
    status: record.status,
    allowedNextStatuses: [...ALLOWED_NEXT_STATUSES[record.status]],
    deliveryArea: record.deliveryArea,
    shippingName: record.shippingName,
    shippingPhone: record.shippingPhone,
    shippingAddress: record.shippingAddress,
    customer: record.customer,
    itemsSubtotalBdt: record.itemsSubtotalBdt,
    discountBdt: record.discountBdt,
    deliveryChargeBdt: record.deliveryChargeBdt,
    totalBdt: record.totalBdt,
    advanceRequiredBdt: record.advanceRequiredBdt,
    courierName: record.courierName,
    trackingNumber: record.trackingNumber,
    customerNote: record.customerNote,
    adminNote: record.adminNote,
    createdBy: record.createdBy,
    confirmedBy: record.confirmedBy,
    timestamps: {
      createdAt: record.createdAt.toISOString(),
      updatedAt: record.updatedAt.toISOString(),
      confirmedAt: record.confirmedAt?.toISOString() ?? null,
      packedAt: record.packedAt?.toISOString() ?? null,
      dispatchedAt: record.dispatchedAt?.toISOString() ?? null,
      deliveredAt: record.deliveredAt?.toISOString() ?? null,
      cancelledAt: record.cancelledAt?.toISOString() ?? null,
      returnedAt: record.returnedAt?.toISOString() ?? null,
    },
    bundles: record.bundles,
    items: record.items.map((item) => ({
      id: item.id,
      orderBundleId: item.orderBundleId,
      variantId: item.variantId,
      sku: item.variant.sku,
      sizeType: item.variant.sizeType,
      itemType: item.itemType,
      productName: item.productNameSnapshot,
      sizeLabel: item.sizeLabelSnapshot,
      quantity: item.quantity,
      unitPriceBdt: item.unitPriceBdt,
      lineTotalBdt: item.lineTotalBdt,
      unitCostBdt: item.unitCostBdt,
      batches: item.batches.map((oib) => ({
        id: oib.id,
        batchId: oib.batchId,
        batchNumber: oib.batch.batchNumber,
        quantity: oib.quantity,
        restockedQty: oib.restockedQty,
        writtenOffQty: oib.writtenOffQty,
        uninspectedQty: Math.max(
          0,
          oib.quantity - oib.restockedQty - oib.writtenOffQty,
        ),
      })),
      suggestedBatches:
        item.batches.length === 0
          ? (suggestedBatchesByVariant.get(item.variantId) ?? [])
          : [],
    })),
    payments: record.payments.map((p) => ({
      id: p.id,
      method: p.method,
      purpose: p.purpose,
      status: p.status,
      amountBdt: p.amountBdt,
      transactionId: p.transactionId,
      senderNumber: p.senderNumber,
      holderType: p.holderType,
      holderUser: p.holderUser,
      courierName: p.courierName,
      verifiedBy: p.verifiedBy,
      verifiedAt: p.verifiedAt?.toISOString() ?? null,
      receivedAt: p.receivedAt?.toISOString() ?? null,
      notes: p.notes,
      createdAt: p.createdAt.toISOString(),
    })),
    paymentSummary,
    stockMovements: record.stockMovements.map((m) => ({
      id: m.id,
      type: m.type,
      sku: m.variant.sku,
      productName: m.variant.product.name,
      sizeLabel: m.variant.sizeLabel,
      batchNumber: m.batch?.batchNumber ?? null,
      quantityDelta: m.quantityDelta,
      reservedDelta: m.reservedDelta,
      reason: m.reason,
      actorName: m.createdBy?.name ?? null,
      createdAt: m.createdAt.toISOString(),
    })),
    auditLogs,
    availablePartners: partners,
  };
}

export async function getAdminOrdersMeta() {
  const [partners, settingsRow, variants] = await Promise.all([
    prisma.user.findMany({
      where: { role: "OWNER", isActive: true },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
    prisma.storeSettings.findUnique({ where: { id: 1 } }),
    prisma.productVariant.findMany({
      where: {
        isActive: true,
        product: { isActive: true },
      },
      select: {
        id: true,
        productId: true,
        sku: true,
        sizeType: true,
        sizeLabel: true,
        priceBdt: true,
        stockOnHand: true,
        stockReserved: true,
        product: {
          select: {
            name: true,
            slug: true,
          },
        },
        batches: {
          where: { remainingQty: { gt: 0 } },
          orderBy: [{ filledAt: "asc" }, { createdAt: "asc" }],
          select: {
            id: true,
            batchNumber: true,
            remainingQty: true,
            filledAt: true,
          },
        },
      },
    }),
  ]);

  const settings = settingsRow ?? DEFAULT_STORE_SETTINGS_FALLBACK;
  const sizeRank = new Map<VariantSize, number>(
    VARIANT_SIZE_ORDER.map((size, idx) => [size, idx]),
  );

  const sortedVariants = [...variants]
    .sort((a, b) => {
      const nameCmp = a.product.name.localeCompare(b.product.name);
      if (nameCmp !== 0) return nameCmp;
      return (sizeRank.get(a.sizeType) ?? 99) - (sizeRank.get(b.sizeType) ?? 99);
    })
    .map((v) => ({
      variantId: v.id,
      productId: v.productId,
      productName: v.product.name,
      productSlug: v.product.slug,
      sku: v.sku,
      sizeType: v.sizeType,
      sizeLabel: v.sizeLabel,
      priceBdt: v.priceBdt,
      stockOnHand: v.stockOnHand,
      stockReserved: v.stockReserved,
      availableStock: Math.max(0, v.stockOnHand - v.stockReserved),
      batches: v.batches.map((b) => ({
        id: b.id,
        batchNumber: b.batchNumber,
        remainingQty: b.remainingQty,
        filledAt: b.filledAt.toISOString(),
      })),
    }));

  return {
    availablePartners: partners,
    storeSettings: {
      deliveryInsideDhakaBdt: settings.deliveryInsideDhakaBdt,
      deliveryOutsideDhakaBdt: settings.deliveryOutsideDhakaBdt,
      requireAdvanceOutsideDhaka: settings.requireAdvanceOutsideDhaka,
      bundle3x15mlPriceBdt: settings.bundle3x15mlPriceBdt,
      bundle3x30mlPriceBdt: settings.bundle3x30mlPriceBdt,
      minStandaloneTesters: settings.minStandaloneTesters,
      freeTesterOn3x15mlEnabled: settings.freeTesterOn3x15mlEnabled,
      freeTesterEvery15mlCount: settings.freeTesterEvery15mlCount,
      freeTesterAppliesToBundle: settings.freeTesterAppliesToBundle,
    },
    variants: sortedVariants,
  };
}

export async function listAdminOrders(query: AdminListOrdersQuery) {
  const where: Prisma.OrderWhereInput = {};

  if (query.status !== "ALL") {
    where.status = query.status;
  }
  if (query.channel !== "ALL") {
    where.channel = query.channel;
  }
  if (query.deliveryArea !== "ALL") {
    where.deliveryArea = query.deliveryArea;
  }
  if (query.q) {
    const normalizedPhone = tryNormalizeBdPhone(query.q);
    where.OR = [
      { orderNumber: { contains: query.q, mode: "insensitive" } },
      { shippingName: { contains: query.q, mode: "insensitive" } },
      { shippingPhone: { contains: query.q, mode: "insensitive" } },
      { trackingNumber: { contains: query.q, mode: "insensitive" } },
      ...(normalizedPhone ? [{ shippingPhone: normalizedPhone }] : []),
    ];
  }

  const [matchingOrders, summaryStats] = await Promise.all([
    prisma.order.findMany({
      where,
      orderBy: [{ createdAt: "desc" }],
      select: {
        id: true,
        orderNumber: true,
        channel: true,
        status: true,
        deliveryArea: true,
        shippingName: true,
        shippingPhone: true,
        itemsSubtotalBdt: true,
        discountBdt: true,
        deliveryChargeBdt: true,
        totalBdt: true,
        advanceRequiredBdt: true,
        courierName: true,
        trackingNumber: true,
        createdAt: true,
        payments: {
          select: {
            status: true,
            amountBdt: true,
          },
        },
        _count: {
          select: { items: true },
        },
      },
    }),
    prisma.$transaction([
      prisma.order.count({ where: { status: "NEW" } }),
      prisma.payment.count({ where: { status: "PENDING_VERIFICATION" } }),
      prisma.order.count({
        where: { status: { in: ["CONFIRMED", "PACKED"] } },
      }),
      prisma.payment.aggregate({
        where: { status: "DUE_FROM_COURIER" },
        _sum: { amountBdt: true },
      }),
      prisma.payment.aggregate({
        where: { status: "DUE_FROM_CUSTOMER" },
        _sum: { amountBdt: true },
      }),
    ]),
  ]);

  const mapped = matchingOrders
    .map((order) => {
      const paymentSummary = computePaymentSummary(
        order.totalBdt,
        order.payments,
      );
      return {
        id: order.id,
        orderNumber: order.orderNumber,
        channel: order.channel,
        status: order.status,
        deliveryArea: order.deliveryArea,
        shippingName: order.shippingName,
        shippingPhone: order.shippingPhone,
        itemCount: order._count.items,
        itemsSubtotalBdt: order.itemsSubtotalBdt,
        discountBdt: order.discountBdt,
        deliveryChargeBdt: order.deliveryChargeBdt,
        totalBdt: order.totalBdt,
        advanceRequiredBdt: order.advanceRequiredBdt,
        courierName: order.courierName,
        trackingNumber: order.trackingNumber,
        paymentSummary,
        createdAt: order.createdAt.toISOString(),
      };
    })
    .filter((row) =>
      query.paymentStatus === "ALL"
        ? true
        : row.paymentSummary.overallStatus === query.paymentStatus,
    );

  const total = mapped.length;
  const totalPages = Math.max(1, Math.ceil(total / query.pageSize));
  const start = (query.page - 1) * query.pageSize;
  const items = mapped.slice(start, start + query.pageSize);

  const [newCount, pendingVerificationCount, toShipCount, codDueAgg, customerDueAgg] =
    summaryStats;

  return {
    items,
    total,
    page: query.page,
    pageSize: query.pageSize,
    totalPages,
    summary: {
      newCount,
      pendingVerificationCount,
      toShipCount,
      codDueBdt: codDueAgg._sum.amountBdt ?? 0,
      customerDueBdt: customerDueAgg._sum.amountBdt ?? 0,
    },
  };
}

export async function getAdminOrderById(orderId: string) {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: ADMIN_ORDER_DETAIL_INCLUDE,
  });

  if (!order) {
    throw new OrderDomainError(404, "ORDER_NOT_FOUND", "Order not found.");
  }

  const unbatchedVariantIds = Array.from(
    new Set(
      order.items
        .filter((i) => i.batches.length === 0)
        .map((i) => i.variantId),
    ),
  );

  const [partners, rawAuditLogs, candidateBatches] = await Promise.all([
    prisma.user.findMany({
      where: { role: "OWNER", isActive: true },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
    prisma.auditLog.findMany({
      where: {
        OR: [
          { entityType: "ORDER", entityId: order.id },
          ...(order.payments.length > 0
            ? [
                {
                  entityType: "PAYMENT" as const,
                  entityId: { in: order.payments.map((p) => p.id) },
                },
              ]
            : []),
        ],
      },
      orderBy: { createdAt: "desc" },
      take: 40,
      include: { actorUser: { select: { name: true } } },
    }),
    unbatchedVariantIds.length > 0
      ? prisma.batch.findMany({
          where: {
            variantId: { in: unbatchedVariantIds },
            remainingQty: { gt: 0 },
          },
          orderBy: [{ filledAt: "asc" }, { createdAt: "asc" }],
          select: {
            id: true,
            variantId: true,
            batchNumber: true,
            remainingQty: true,
            filledAt: true,
          },
        })
      : Promise.resolve([]),
  ]);

  const suggestedBatchesByVariant = new Map<
    string,
    Array<{ id: string; batchNumber: string; remainingQty: number; filledAt: string }>
  >();

  for (const b of candidateBatches) {
    const entry = {
      id: b.id,
      batchNumber: b.batchNumber,
      remainingQty: b.remainingQty,
      filledAt: b.filledAt.toISOString(),
    };
    const existing = suggestedBatchesByVariant.get(b.variantId);
    if (existing) existing.push(entry);
    else suggestedBatchesByVariant.set(b.variantId, [entry]);
  }

  const auditLogs = rawAuditLogs.map((log) => ({
    id: log.id,
    action: log.action,
    reason: log.reason,
    actorName: log.actorUser?.name ?? null,
    createdAt: log.createdAt.toISOString(),
  }));

  return toAdminOrderDetailDto(
    order,
    partners,
    auditLogs,
    suggestedBatchesByVariant,
  );
}

function buildAdminCreateCanonicalPayload(
  input: AdminCreateOrderInput,
): Record<string, unknown> {
  return {
    op: "ADMIN_ORDER_CREATE",
    channel: input.channel,
    deliveryArea: input.deliveryArea,
    customer: input.customer ?? null,
    items: [...input.items].sort((a, b) =>
      a.variantId.localeCompare(b.variantId),
    ),
    bundles: input.bundles.map((b) => ({
      bundleType: b.bundleType,
      items: [...b.items].sort((a, bItem) =>
        a.variantId.localeCompare(bItem.variantId),
      ),
    })),
    freeTesters: [...input.freeTesters].sort((a, b) =>
      a.variantId.localeCompare(b.variantId),
    ),
    discount: input.discount ?? null,
    initialStatus: input.initialStatus,
    overrideAdvanceCheck: input.overrideAdvanceCheck,
    overrideAdvanceReason: input.overrideAdvanceReason ?? null,
    payment: input.payment ?? null,
    batchAllocations: input.batchAllocations ?? null,
    customerNote: input.customerNote ?? null,
    adminNote: input.adminNote ?? null,
  };
}

/**
 * Admin manual social/delivery order OR in-person quick sale (POST /api/admin/orders).
 */
export async function createAdminOrder(
  input: AdminCreateOrderInput,
  actorUserId: string,
  options?: OrderServiceOptions,
) {
  const payloadHash = computeIdempotencyHash(
    buildAdminCreateCanonicalPayload(input),
  );

  const checkExisting = async () => {
    const existing = await prisma.order.findUnique({
      where: { idempotencyKey: input.idempotencyKey },
      select: { id: true, idempotencyHash: true },
    });
    if (!existing) return null;
    if (!existing.idempotencyHash || existing.idempotencyHash !== payloadHash) {
      throw new OrderDomainError(
        409,
        "IDEMPOTENCY_KEY_CONFLICT",
        "This idempotency key was already used with different order details.",
      );
    }
    const detail = await getAdminOrderById(existing.id);
    return { replayed: true, order: detail, stockAvailabilityChanged: false };
  };

  const preExisting = await checkExisting();
  if (preExisting) return preExisting;

  const isQuickSale = input.channel === "QUICK_SALE";
  const { sortedVariantIds } = aggregateOrderVariantQuantities({
    items: input.items,
    bundles: input.bundles,
    freeTesters: input.freeTesters,
  });

  const maxOrderNumberAttempts = 5;

  for (let attempt = 1; attempt <= maxOrderNumberAttempts; attempt += 1) {
    try {
      const txResult = await prisma.$transaction(async (tx) => {
        const settings = await loadStoreSettingsInTx(tx);
        const variantsById = await lockVariantsForUpdate(tx, sortedVariantIds);

        const pricing = computeOrderPricing({
          items: input.items,
          bundles: input.bundles,
          freeTesters: input.freeTesters,
          deliveryArea: input.deliveryArea,
          settings,
          variantsById,
          // Relax standalone tester minimum for in-person QUICK_SALE, keep strict on delivery
          enforceMinStandaloneTesters: !isQuickSale,
          discount: input.discount,
        });

        await verifyBatchCapacityCoversReservation(
          tx,
          pricing.sortedVariantIds,
          variantsById,
          pricing.aggregatedVariantQty,
          true,
        );

        // Validate partner if payment is PAID
        let verifiedPartnerId: string | null = null;
        if (input.payment?.mode === "PAID") {
          const partner = await requireActiveOwnerPartner(
            tx,
            input.payment.receivedByPartnerId!,
          );
          verifiedPartnerId = partner.id;
        }

        // Validate advance payment gate when creating a delivery order directly in CONFIRMED
        const paymentAmountBdt =
          input.payment?.amountBdt ??
          (input.payment?.purpose === "ADVANCE_DELIVERY"
            ? pricing.deliveryChargeBdt
            : pricing.totalBdt);

        if (input.payment && paymentAmountBdt > pricing.totalBdt) {
          throw new OrderDomainError(
            400,
            "INVALID_PAYMENT_AMOUNT",
            `Payment amount (৳${paymentAmountBdt}) cannot exceed order total (৳${pricing.totalBdt}).`,
          );
        }

        const verifiedUpfrontBdt =
          input.payment?.mode === "PAID" ? paymentAmountBdt : 0;

        if (
          !isQuickSale &&
          input.initialStatus === "CONFIRMED" &&
          pricing.advanceRequiredBdt > 0 &&
          verifiedUpfrontBdt < pricing.advanceRequiredBdt &&
          !input.overrideAdvanceCheck
        ) {
          throw new OrderDomainError(
            409,
            "ADVANCE_PAYMENT_UNVERIFIED",
            `Outside Dhaka orders require at least ৳${pricing.advanceRequiredBdt} verified advance payment before confirmation (or pass overrideAdvanceCheck with a reason).`,
          );
        }

        // Upsert customer when provided (anonymous allowed ONLY for paid QUICK_SALE)
        let customerId: string | null = null;
        let shippingName: string | null = null;
        let shippingPhone: string | null = null;
        let shippingAddress: string | null = null;

        if (input.customer) {
          shippingName = input.customer.name;
          shippingPhone = input.customer.phone;
          shippingAddress = input.customer.address ?? null;

          const existingCustomer = await tx.customer.findUnique({
            where: { phone: input.customer.phone },
            select: { id: true, defaultAddress: true, defaultArea: true },
          });

          if (existingCustomer) {
            customerId = existingCustomer.id;
            const updates: Prisma.CustomerUpdateInput = {};
            if (!existingCustomer.defaultAddress?.trim() && shippingAddress) {
              updates.defaultAddress = shippingAddress;
            }
            if (!existingCustomer.defaultArea && !isQuickSale) {
              updates.defaultArea = input.deliveryArea;
            }
            if (Object.keys(updates).length > 0) {
              await tx.customer.update({
                where: { id: customerId },
                data: updates,
              });
            }
          } else {
            const createdCustomer = await tx.customer.create({
              data: {
                phone: input.customer.phone,
                name: input.customer.name,
                defaultAddress: shippingAddress,
                defaultArea: isQuickSale ? null : input.deliveryArea,
              },
              select: { id: true },
            });
            customerId = createdCustomer.id;
          }
        }

        const now = new Date();
        const orderNumber = generateDhakaOrderNumber(now);
        const orderStatus: OrderStatus = isQuickSale
          ? "DELIVERED"
          : input.initialStatus;

        const createdOrder = await tx.order.create({
          data: {
            orderNumber,
            customerId,
            channel: input.channel,
            status: orderStatus,
            deliveryArea: input.deliveryArea,
            shippingName,
            shippingPhone,
            shippingAddress,
            itemsSubtotalBdt: pricing.itemsSubtotalBdt,
            discountBdt: pricing.discountBdt,
            deliveryChargeBdt: pricing.deliveryChargeBdt,
            totalBdt: pricing.totalBdt,
            advanceRequiredBdt: pricing.advanceRequiredBdt,
            confirmedAt:
              orderStatus === "CONFIRMED" || isQuickSale ? now : null,
            confirmedById:
              orderStatus === "CONFIRMED" || isQuickSale ? actorUserId : null,
            deliveredAt: isQuickSale ? now : null,
            customerNote: input.customerNote ?? null,
            adminNote: input.adminNote ?? null,
            idempotencyKey: input.idempotencyKey,
            idempotencyHash: payloadHash,
            createdById: actorUserId,
          },
          select: { id: true },
        });

        // Persist order items and bundles
        const createdOrderItems: Array<{
          id: string;
          variantId: string;
          quantity: number;
          label: string;
        }> = [];

        for (const line of pricing.standardItems) {
          const item = await tx.orderItem.create({
            data: {
              orderId: createdOrder.id,
              variantId: line.variantId,
              itemType: "STANDARD",
              productNameSnapshot: line.productNameSnapshot,
              sizeLabelSnapshot: line.sizeLabelSnapshot,
              quantity: line.quantity,
              unitPriceBdt: line.unitPriceBdt,
              lineTotalBdt: line.lineTotalBdt,
              unitCostBdt: line.unitCostBdt,
            },
            select: { id: true },
          });
          createdOrderItems.push({
            id: item.id,
            variantId: line.variantId,
            quantity: line.quantity,
            label: `${line.productNameSnapshot} (${line.sizeLabelSnapshot})`,
          });
        }

        for (const bundle of pricing.bundles) {
          const orderBundle = await tx.orderBundle.create({
            data: {
              orderId: createdOrder.id,
              bundleType: bundle.bundleType,
              bundleTitle: bundle.bundleTitle,
              bundlePriceBdt: bundle.bundlePriceBdt,
            },
            select: { id: true },
          });

          for (const bItem of bundle.items) {
            const item = await tx.orderItem.create({
              data: {
                orderId: createdOrder.id,
                orderBundleId: orderBundle.id,
                variantId: bItem.variantId,
                itemType: "BUNDLE_ITEM",
                productNameSnapshot: bItem.productNameSnapshot,
                sizeLabelSnapshot: bItem.sizeLabelSnapshot,
                quantity: bItem.quantity,
                unitPriceBdt: 0,
                lineTotalBdt: 0,
                unitCostBdt: bItem.unitCostBdt,
              },
              select: { id: true },
            });
            createdOrderItems.push({
              id: item.id,
              variantId: bItem.variantId,
              quantity: bItem.quantity,
              label: `${bItem.productNameSnapshot} (${bItem.sizeLabelSnapshot})`,
            });
          }
        }

        for (const tester of pricing.freeTesters) {
          const item = await tx.orderItem.create({
            data: {
              orderId: createdOrder.id,
              variantId: tester.variantId,
              itemType: "FREE_TESTER",
              productNameSnapshot: tester.productNameSnapshot,
              sizeLabelSnapshot: tester.sizeLabelSnapshot,
              quantity: tester.quantity,
              unitPriceBdt: 0,
              lineTotalBdt: 0,
              unitCostBdt: tester.unitCostBdt,
            },
            select: { id: true },
          });
          createdOrderItems.push({
            id: item.id,
            variantId: tester.variantId,
            quantity: tester.quantity,
            label: `${tester.productNameSnapshot} (${tester.sizeLabelSnapshot})`,
          });
        }

        let stockAvailabilityChanged = false;

        if (isQuickSale) {
          // Immediate multi-batch deduction for QUICK_SALE
          const batchesByVariant = await lockActiveBatchesForVariants(
            tx,
            pricing.sortedVariantIds,
          );

          // If owner passed explicit batchAllocations, build per-variant pool in requested order
          const explicitPoolByVariant = new Map<
            string,
            Array<{ batchId: string; remaining: number }>
          >();

          if (input.batchAllocations && input.batchAllocations.length > 0) {
            const sumByVariant = new Map<string, number>();
            const requestedByBatch = new Map<string, number>();

            for (const alloc of input.batchAllocations) {
              const variantBatches = batchesByVariant.get(alloc.variantId) ?? [];
              const batch = variantBatches.find((b) => b.id === alloc.batchId);
              if (!batch) {
                throw new OrderDomainError(
                  400,
                  "INVALID_BATCH_ALLOCATION",
                  "Selected batch does not belong to the specified variant or has no stock.",
                );
              }
              const nextBatchReq =
                (requestedByBatch.get(alloc.batchId) ?? 0) + alloc.quantity;
              if (nextBatchReq > batch.remainingQty) {
                throw new OrderDomainError(
                  409,
                  "INSUFFICIENT_BATCH_STOCK",
                  `Batch "${batch.batchNumber}" only has ${batch.remainingQty} remaining.`,
                );
              }
              requestedByBatch.set(alloc.batchId, nextBatchReq);
              sumByVariant.set(
                alloc.variantId,
                (sumByVariant.get(alloc.variantId) ?? 0) + alloc.quantity,
              );

              const pool = explicitPoolByVariant.get(alloc.variantId) ?? [];
              pool.push({ batchId: alloc.batchId, remaining: alloc.quantity });
              explicitPoolByVariant.set(alloc.variantId, pool);
            }

            for (const [variantId, requestedQty] of pricing.aggregatedVariantQty) {
              const providedQty = sumByVariant.get(variantId) ?? 0;
              if (providedQty !== requestedQty) {
                throw new OrderDomainError(
                  400,
                  "INVALID_BATCH_ALLOCATION",
                  "Custom batch allocations must match the exact ordered quantity for every variant.",
                );
              }
            }
          }

          const batchDeductions = new Map<string, number>();

          for (const item of createdOrderItems) {
            let allocations: Array<{ batchId: string; quantity: number }>;

            const explicitPool = explicitPoolByVariant.get(item.variantId);
            if (explicitPool) {
              allocations = [];
              let need = item.quantity;
              for (const slot of explicitPool) {
                if (need <= 0) break;
                if (slot.remaining <= 0) continue;
                const take = Math.min(slot.remaining, need);
                slot.remaining -= take;
                need -= take;
                allocations.push({ batchId: slot.batchId, quantity: take });
              }
            } else {
              const variantBatches = batchesByVariant.get(item.variantId) ?? [];
              allocations = allocateFifoForItem(
                variantBatches,
                item.quantity,
                item.label,
              );
            }

            // Merge same batchId per item (in case explicitPool repeated a batch)
            const mergedByBatch = new Map<string, number>();
            for (const alloc of allocations) {
              mergedByBatch.set(
                alloc.batchId,
                (mergedByBatch.get(alloc.batchId) ?? 0) + alloc.quantity,
              );
            }

            for (const [batchId, qty] of mergedByBatch) {
              await tx.orderItemBatch.create({
                data: {
                  orderItemId: item.id,
                  batchId,
                  quantity: qty,
                },
              });

              await tx.stockMovement.create({
                data: {
                  variantId: item.variantId,
                  batchId,
                  orderId: createdOrder.id,
                  orderItemId: item.id,
                  type: "QUICK_SALE",
                  quantityDelta: -qty,
                  reservedDelta: 0,
                  reason: `Quick sale ${orderNumber}`,
                  createdById: actorUserId,
                },
              });

              batchDeductions.set(
                batchId,
                (batchDeductions.get(batchId) ?? 0) + qty,
              );
            }
          }

          for (const [batchId, qty] of batchDeductions) {
            await tx.batch.update({
              where: { id: batchId },
              data: { remainingQty: { decrement: qty } },
            });
          }

          for (const variantId of pricing.sortedVariantIds) {
            const variant = variantsById.get(variantId)!;
            const deductQty = pricing.aggregatedVariantQty.get(variantId) ?? 0;
            const beforeAvailable = variant.stockOnHand - variant.stockReserved;
            const afterAvailable = beforeAvailable - deductQty;
            if ((beforeAvailable > 0) !== (afterAvailable > 0)) {
              stockAvailabilityChanged = true;
            }
            await tx.productVariant.update({
              where: { id: variantId },
              data: { stockOnHand: variant.stockOnHand - deductQty },
            });
          }
        } else {
          // Reserve stock atomically for manual delivery orders
          for (const variantId of pricing.sortedVariantIds) {
            const variant = variantsById.get(variantId)!;
            const reserveQty = pricing.aggregatedVariantQty.get(variantId) ?? 0;
            const beforeAvailable = variant.stockOnHand - variant.stockReserved;
            const afterAvailable = beforeAvailable - reserveQty;
            if ((beforeAvailable > 0) !== (afterAvailable > 0)) {
              stockAvailabilityChanged = true;
            }
            await tx.productVariant.update({
              where: { id: variantId },
              data: { stockReserved: variant.stockReserved + reserveQty },
            });
          }

          for (const item of createdOrderItems) {
            await tx.stockMovement.create({
              data: {
                variantId: item.variantId,
                orderId: createdOrder.id,
                orderItemId: item.id,
                type: "ORDER_RESERVE",
                quantityDelta: 0,
                reservedDelta: item.quantity,
                reason: `Reserved for manual order ${orderNumber}`,
                createdById: actorUserId,
              },
            });
          }
        }

        // Record initial payment when provided
        if (input.payment) {
          let status: PaymentStatus;
          let holderType: MoneyHolderType;
          let holderUserId: string | null = null;
          let verifiedById: string | null = null;
          let verifiedAt: Date | null = null;
          let receivedAt: Date | null = null;

          if (input.payment.mode === "PAID") {
            status = "VERIFIED";
            holderType = "PARTNER";
            holderUserId = verifiedPartnerId;
            verifiedById = actorUserId;
            verifiedAt = now;
            receivedAt = now;
          } else if (input.payment.mode === "DUE_FROM_CUSTOMER") {
            status = "DUE_FROM_CUSTOMER";
            holderType = "CUSTOMER_DUE";
          } else {
            status = "PENDING_VERIFICATION";
            holderType = "PARTNER";
          }

          await tx.payment.create({
            data: {
              orderId: createdOrder.id,
              method: input.payment.method,
              purpose: input.payment.purpose,
              status,
              amountBdt: paymentAmountBdt,
              transactionId: input.payment.transactionId ?? null,
              senderNumber: input.payment.senderNumber ?? null,
              holderType,
              holderUserId,
              verifiedById,
              verifiedAt,
              receivedAt,
              notes: input.payment.notes ?? null,
            },
          });
        }

        await tx.auditLog.create({
          data: {
            actorUserId,
            entityType: "ORDER",
            entityId: createdOrder.id,
            action: isQuickSale ? "QUICK_SALE_CREATE" : "ADMIN_ORDER_CREATE",
            afterData: {
              orderNumber,
              channel: input.channel,
              status: orderStatus,
              deliveryArea: input.deliveryArea,
              itemsSubtotalBdt: pricing.itemsSubtotalBdt,
              discount: input.discount ?? null,
              discountBdt: pricing.discountBdt,
              deliveryChargeBdt: pricing.deliveryChargeBdt,
              totalBdt: pricing.totalBdt,
              overrideAdvanceCheck: input.overrideAdvanceCheck,
            },
            reason: input.overrideAdvanceReason ?? input.adminNote ?? null,
          },
        });

        return {
          orderId: createdOrder.id,
          stockAvailabilityChanged,
        };
      });

      if (txResult.stockAvailabilityChanged) {
        firePublicProductsRevalidate(options?.revalidatePublicProducts);
      }

      const detail = await getAdminOrderById(txResult.orderId);
      return {
        replayed: false,
        order: detail,
        stockAvailabilityChanged: txResult.stockAvailabilityChanged,
      };
    } catch (err) {
      if (isUniqueConstraintOn(err, "idempotencyKey")) {
        const replay = await checkExisting();
        if (replay) return replay;
      }
      if (isUniqueConstraintOn(err, "transactionId")) {
        throw new OrderDomainError(
          409,
          "DUPLICATE_TRANSACTION_ID",
          "This transaction ID has already been recorded on another payment.",
        );
      }
      if (
        isUniqueConstraintOn(err, "orderNumber") &&
        attempt < maxOrderNumberAttempts
      ) {
        continue;
      }
      throw err;
    }
  }

  throw new OrderDomainError(
    500,
    "ORDER_NUMBER_GENERATION_FAILED",
    "Could not generate a unique order number. Please try again.",
  );
}

/**
 * Validated status transitions (PATCH /api/admin/orders/:id/status).
 */
export async function updateAdminOrderStatus(
  orderId: string,
  input: AdminUpdateOrderStatusInput,
  actorUserId: string,
  options?: OrderServiceOptions,
) {
  const txResult = await prisma.$transaction(async (tx) => {
    // Lock the Order row first so concurrent status changes serialize cleanly
    const lockedOrders = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM "Order" WHERE "id" = ${orderId} FOR UPDATE
    `;
    if (lockedOrders.length === 0) {
      throw new OrderDomainError(404, "ORDER_NOT_FOUND", "Order not found.");
    }

    const order = await tx.order.findUniqueOrThrow({
      where: { id: orderId },
      include: {
        items: {
          orderBy: { createdAt: "asc" },
          select: {
            id: true,
            variantId: true,
            productNameSnapshot: true,
            sizeLabelSnapshot: true,
            quantity: true,
            unitCostBdt: true,
          },
        },
        payments: {
          select: {
            id: true,
            status: true,
            amountBdt: true,
          },
        },
      },
    });

    const allowedNext = ALLOWED_NEXT_STATUSES[order.status];
    if (!allowedNext.includes(input.status)) {
      throw new OrderDomainError(
        409,
        "INVALID_STATUS_TRANSITION",
        `Cannot transition order from ${order.status} to ${input.status}.`,
        { currentStatus: order.status, allowedNextStatuses: [...allowedNext] },
      );
    }

    const now = new Date();
    let stockAvailabilityChanged = false;
    const orderUpdate: Prisma.OrderUpdateInput = {
      status: input.status,
    };

    if (input.status === "CONFIRMED") {
      const summary = computePaymentSummary(order.totalBdt, order.payments);
      if (
        order.advanceRequiredBdt > 0 &&
        summary.paidBdt < order.advanceRequiredBdt &&
        !input.overrideAdvanceCheck
      ) {
        throw new OrderDomainError(
          409,
          "ADVANCE_PAYMENT_UNVERIFIED",
          `Verify at least ৳${order.advanceRequiredBdt} advance payment before confirming this Outside Dhaka order (or use overrideAdvanceCheck with a reason).`,
        );
      }

      orderUpdate.confirmedAt = now;
      orderUpdate.confirmedBy = { connect: { id: actorUserId } };
    } else if (input.status === "PACKED") {
      orderUpdate.packedAt = now;
    } else if (input.status === "SENT_TO_PATHAO") {
      const sortedVariantIds = Array.from(
        new Set(order.items.map((i) => i.variantId)),
      ).sort((a, b) => a.localeCompare(b));

      const variantsById = await lockVariantsForUpdate(tx, sortedVariantIds);
      const batchesByVariant = await lockActiveBatchesForVariants(
        tx,
        sortedVariantIds,
      );

      // Build optional custom allocations grouped by orderItemId
      const customByItem = new Map<
        string,
        Array<{ batchId: string; quantity: number }>
      >();

      if (input.batchAllocations && input.batchAllocations.length > 0) {
        const itemsById = new Map(order.items.map((i) => [i.id, i]));
        const totalByBatch = new Map<string, number>();

        for (const alloc of input.batchAllocations) {
          const item = itemsById.get(alloc.orderItemId);
          if (!item) {
            throw new OrderDomainError(
              400,
              "INVALID_BATCH_ALLOCATION",
              "Batch allocation references an item not in this order.",
            );
          }

          const variantBatches = batchesByVariant.get(item.variantId) ?? [];
          const batch = variantBatches.find((b) => b.id === alloc.batchId);
          if (!batch) {
            throw new OrderDomainError(
              400,
              "INVALID_BATCH_ALLOCATION",
              "Selected batch does not match the item's variant or has no stock.",
            );
          }

          const nextTotal =
            (totalByBatch.get(alloc.batchId) ?? 0) + alloc.quantity;
          if (nextTotal > batch.remainingQty) {
            throw new OrderDomainError(
              409,
              "INSUFFICIENT_BATCH_STOCK",
              `Batch "${batch.batchNumber}" only has ${batch.remainingQty} remaining.`,
            );
          }
          totalByBatch.set(alloc.batchId, nextTotal);

          const existing = customByItem.get(item.id) ?? [];
          existing.push({ batchId: alloc.batchId, quantity: alloc.quantity });
          customByItem.set(item.id, existing);
        }

        // Validate every item with custom allocations sums to exact item.quantity
        for (const [itemId, allocs] of customByItem) {
          const item = itemsById.get(itemId)!;
          const sum = allocs.reduce((s, a) => s + a.quantity, 0);
          if (sum !== item.quantity) {
            throw new OrderDomainError(
              400,
              "INVALID_BATCH_ALLOCATION",
              `Custom batch allocation for ${item.productNameSnapshot} (${item.sizeLabelSnapshot}) must total ${item.quantity}.`,
            );
          }
        }
      }

      const batchDeductions = new Map<string, number>();
      const variantDeductions = new Map<string, number>();

      for (const item of order.items) {
        const variant = variantsById.get(item.variantId)!;
        const label = `${item.productNameSnapshot} (${item.sizeLabelSnapshot})`;

        // Snapshot current variant cost at dispatch time
        if (variant.costBdt !== item.unitCostBdt) {
          await tx.orderItem.update({
            where: { id: item.id },
            data: { unitCostBdt: variant.costBdt },
          });
        }

        let rawAllocations: Array<{ batchId: string; quantity: number }>;
        const custom = customByItem.get(item.id);
        if (custom) {
          rawAllocations = custom;
          const variantBatches = batchesByVariant.get(item.variantId) ?? [];
          for (const alloc of custom) {
            const batch = variantBatches.find((b) => b.id === alloc.batchId);
            if (batch) batch.remainingQty -= alloc.quantity;
          }
        } else {
          const variantBatches = batchesByVariant.get(item.variantId) ?? [];
          rawAllocations = allocateFifoForItem(
            variantBatches,
            item.quantity,
            label,
          );
        }

        const mergedByBatch = new Map<string, number>();
        for (const alloc of rawAllocations) {
          mergedByBatch.set(
            alloc.batchId,
            (mergedByBatch.get(alloc.batchId) ?? 0) + alloc.quantity,
          );
        }

        for (const [batchId, qty] of mergedByBatch) {
          await tx.orderItemBatch.create({
            data: {
              orderItemId: item.id,
              batchId,
              quantity: qty,
            },
          });

          await tx.stockMovement.create({
            data: {
              variantId: item.variantId,
              batchId,
              orderId: order.id,
              orderItemId: item.id,
              type: "ORDER_DISPATCH",
              quantityDelta: -qty,
              reservedDelta: -qty,
              reason: `Dispatched order ${order.orderNumber}`,
              createdById: actorUserId,
            },
          });

          batchDeductions.set(
            batchId,
            (batchDeductions.get(batchId) ?? 0) + qty,
          );
        }

        variantDeductions.set(
          item.variantId,
          (variantDeductions.get(item.variantId) ?? 0) + item.quantity,
        );
      }

      for (const [batchId, qty] of batchDeductions) {
        await tx.batch.update({
          where: { id: batchId },
          data: { remainingQty: { decrement: qty } },
        });
      }

      for (const variantId of sortedVariantIds) {
        const variant = variantsById.get(variantId)!;
        const qty = variantDeductions.get(variantId) ?? 0;
        await tx.productVariant.update({
          where: { id: variantId },
          data: {
            stockOnHand: variant.stockOnHand - qty,
            stockReserved: variant.stockReserved - qty,
          },
        });
      }

      orderUpdate.dispatchedAt = now;
      orderUpdate.courierName =
        input.courierName ?? order.courierName ?? "Pathao";
      if (input.trackingNumber !== undefined) {
        orderUpdate.trackingNumber = input.trackingNumber;
      }
    } else if (input.status === "DELIVERED") {
      orderUpdate.deliveredAt = now;

      if (order.deliveryArea !== "IN_PERSON") {
        const summary = computePaymentSummary(order.totalBdt, order.payments);
        const alreadyTrackedBdt =
          summary.paidBdt +
          summary.dueFromCourierBdt +
          summary.dueFromCustomerBdt;
        const remainingCodBdt = Math.max(0, order.totalBdt - alreadyTrackedBdt);

        if (remainingCodBdt > 0) {
          await tx.payment.create({
            data: {
              orderId: order.id,
              method: "COD",
              purpose: "COD_COLLECTION",
              status: "DUE_FROM_COURIER",
              amountBdt: remainingCodBdt,
              holderType: "COURIER",
              holderUserId: null,
              courierName: order.courierName ?? "Pathao",
              notes: "COD collected by courier, pending remittance",
            },
          });
        }
      }
    } else if (input.status === "CANCELLED") {
      const sortedVariantIds = Array.from(
        new Set(order.items.map((i) => i.variantId)),
      ).sort((a, b) => a.localeCompare(b));

      const variantsById = await lockVariantsForUpdate(tx, sortedVariantIds);
      const releaseByVariant = new Map<string, number>();

      for (const item of order.items) {
        releaseByVariant.set(
          item.variantId,
          (releaseByVariant.get(item.variantId) ?? 0) + item.quantity,
        );

        await tx.stockMovement.create({
          data: {
            variantId: item.variantId,
            orderId: order.id,
            orderItemId: item.id,
            type: "ORDER_RELEASE",
            quantityDelta: 0,
            reservedDelta: -item.quantity,
            reason: input.reason ?? `Cancelled order ${order.orderNumber}`,
            createdById: actorUserId,
          },
        });
      }

      for (const variantId of sortedVariantIds) {
        const variant = variantsById.get(variantId)!;
        const releaseQty = releaseByVariant.get(variantId) ?? 0;
        const beforeAvailable = variant.stockOnHand - variant.stockReserved;
        const afterAvailable = beforeAvailable + releaseQty;

        if ((beforeAvailable > 0) !== (afterAvailable > 0)) {
          stockAvailabilityChanged = true;
        }

        await tx.productVariant.update({
          where: { id: variantId },
          data: {
            stockReserved: Math.max(0, variant.stockReserved - releaseQty),
          },
        });
      }

      orderUpdate.cancelledAt = now;
    } else if (input.status === "RETURNED") {
      orderUpdate.returnedAt = now;

      // Void unsettled courier COD due when a dispatched parcel is returned/refused
      await tx.payment.updateMany({
        where: {
          orderId: order.id,
          status: "DUE_FROM_COURIER",
        },
        data: {
          status: "REJECTED",
          notes: `Order returned: ${input.reason ?? "Parcel returned"}`,
        },
      });
    }

    await tx.order.update({
      where: { id: order.id },
      data: orderUpdate,
    });

    await tx.auditLog.create({
      data: {
        actorUserId,
        entityType: "ORDER",
        entityId: order.id,
        action: "ORDER_STATUS_CHANGE",
        beforeData: {
          status: order.status,
          courierName: order.courierName,
          trackingNumber: order.trackingNumber,
        },
        afterData: {
          status: input.status,
          courierName:
            typeof orderUpdate.courierName === "string"
              ? orderUpdate.courierName
              : order.courierName,
          trackingNumber:
            typeof orderUpdate.trackingNumber === "string"
              ? orderUpdate.trackingNumber
              : order.trackingNumber,
          overrideAdvanceCheck: input.overrideAdvanceCheck,
        },
        reason: input.reason ?? null,
      },
    });

    return { stockAvailabilityChanged };
  });

  if (txResult.stockAvailabilityChanged) {
    firePublicProductsRevalidate(options?.revalidatePublicProducts);
  }

  const detail = await getAdminOrderById(orderId);
  return {
    order: detail,
    stockAvailabilityChanged: txResult.stockAvailabilityChanged,
  };
}

/**
 * Post-dispatch return inspection (POST /api/admin/orders/:id/return-inspect).
 * Requires an explicit RESELLABLE vs DAMAGED choice per OrderItemBatch.
 */
export async function inspectReturnedOrder(
  orderId: string,
  input: AdminReturnInspectInput,
  actorUserId: string,
  options?: OrderServiceOptions,
) {
  const txResult = await prisma.$transaction(async (tx) => {
    const order = await tx.order.findUnique({
      where: { id: orderId },
      select: { id: true, orderNumber: true, status: true },
    });

    if (!order) {
      throw new OrderDomainError(404, "ORDER_NOT_FOUND", "Order not found.");
    }
    if (order.status !== "RETURNED") {
      throw new OrderDomainError(
        409,
        "INVALID_ORDER_STATE",
        "Return inspection is only allowed on RETURNED orders.",
      );
    }

    const oibIds = Array.from(
      new Set(input.inspections.map((i) => i.orderItemBatchId)),
    ).sort((a, b) => a.localeCompare(b));

    const oibs = await tx.orderItemBatch.findMany({
      where: { id: { in: oibIds } },
      include: {
        orderItem: {
          select: {
            id: true,
            orderId: true,
            variantId: true,
            productNameSnapshot: true,
            sizeLabelSnapshot: true,
          },
        },
        batch: {
          select: {
            id: true,
            batchNumber: true,
          },
        },
      },
    });

    const oibById = new Map(oibs.map((row) => [row.id, row]));
    for (const id of oibIds) {
      const row = oibById.get(id);
      if (!row || row.orderItem.orderId !== order.id) {
        throw new OrderDomainError(
          404,
          "ORDER_ITEM_BATCH_NOT_FOUND",
          "Referenced batch allocation does not belong to this order.",
        );
      }
    }

    const sortedVariantIds = Array.from(
      new Set(oibs.map((row) => row.orderItem.variantId)),
    ).sort((a, b) => a.localeCompare(b));

    const variantsById = await lockVariantsForUpdate(tx, sortedVariantIds);

    // Track cumulative inspection per oib so multiple entries for same oib stay within bounds
    const oibProgress = new Map(
      oibs.map((row) => [
        row.id,
        {
          restocked: row.restockedQty,
          writtenOff: row.writtenOffQty,
          total: row.quantity,
        },
      ]),
    );

    const restockByVariant = new Map<string, number>();
    const restockByBatch = new Map<string, number>();
    const auditEntries: Array<Record<string, unknown>> = [];

    for (const entry of input.inspections) {
      const oib = oibById.get(entry.orderItemBatchId)!;
      const prog = oibProgress.get(oib.id)!;
      const uninspected = prog.total - prog.restocked - prog.writtenOff;

      if (entry.quantity > uninspected) {
        throw new OrderDomainError(
          409,
          "RETURN_QTY_EXCEEDED",
          `Only ${uninspected} uninspected unit(s) remain for ${oib.orderItem.productNameSnapshot} (${oib.batch.batchNumber}).`,
        );
      }

      if (entry.disposition === "RESELLABLE") {
        prog.restocked += entry.quantity;
        restockByBatch.set(
          oib.batchId,
          (restockByBatch.get(oib.batchId) ?? 0) + entry.quantity,
        );
        restockByVariant.set(
          oib.orderItem.variantId,
          (restockByVariant.get(oib.orderItem.variantId) ?? 0) + entry.quantity,
        );

        await tx.stockMovement.create({
          data: {
            variantId: oib.orderItem.variantId,
            batchId: oib.batchId,
            orderId: order.id,
            orderItemId: oib.orderItemId,
            type: "RETURN_RESTOCK",
            quantityDelta: entry.quantity,
            reservedDelta: 0,
            reason:
              entry.reason ??
              `Returned resellable stock (${order.orderNumber})`,
            createdById: actorUserId,
          },
        });
      } else {
        prog.writtenOff += entry.quantity;

        await tx.stockMovement.create({
          data: {
            variantId: oib.orderItem.variantId,
            batchId: oib.batchId,
            orderId: order.id,
            orderItemId: oib.orderItemId,
            type: "RETURN_WRITEOFF",
            quantityDelta: 0,
            reservedDelta: 0,
            reason:
              entry.reason ?? `Returned damaged write-off (${order.orderNumber})`,
            createdById: actorUserId,
          },
        });
      }

      auditEntries.push({
        orderItemBatchId: oib.id,
        batchNumber: oib.batch.batchNumber,
        disposition: entry.disposition,
        quantity: entry.quantity,
        reason: entry.reason ?? null,
      });
    }

    for (const [oibId, prog] of oibProgress) {
      await tx.orderItemBatch.update({
        where: { id: oibId },
        data: {
          restockedQty: prog.restocked,
          writtenOffQty: prog.writtenOff,
        },
      });
    }

    for (const [batchId, qty] of restockByBatch) {
      await tx.batch.update({
        where: { id: batchId },
        data: { remainingQty: { increment: qty } },
      });
    }

    let stockAvailabilityChanged = false;
    for (const [variantId, qty] of restockByVariant) {
      const variant = variantsById.get(variantId)!;
      const beforeAvailable = variant.stockOnHand - variant.stockReserved;
      const afterAvailable = beforeAvailable + qty;
      if ((beforeAvailable > 0) !== (afterAvailable > 0)) {
        stockAvailabilityChanged = true;
      }

      await tx.productVariant.update({
        where: { id: variantId },
        data: { stockOnHand: variant.stockOnHand + qty },
      });
    }

    await tx.auditLog.create({
      data: {
        actorUserId,
        entityType: "ORDER",
        entityId: order.id,
        action: "ORDER_RETURN_INSPECT",
        afterData: { inspections: auditEntries } as Prisma.InputJsonValue,
      },
    });

    return { stockAvailabilityChanged };
  });

  if (txResult.stockAvailabilityChanged) {
    firePublicProductsRevalidate(options?.revalidatePublicProducts);
  }

  const detail = await getAdminOrderById(orderId);
  return {
    order: detail,
    stockAvailabilityChanged: txResult.stockAvailabilityChanged,
  };
}

/**
 * Record a manual payment, COD remittance, due settlement, or refund
 * (POST /api/admin/orders/:id/payments).
 */
export async function recordAdminOrderPayment(
  orderId: string,
  input: AdminRecordPaymentInput,
  actorUserId: string,
) {
  try {
    await prisma.$transaction(async (tx) => {
      const order = await tx.order.findUnique({
        where: { id: orderId },
        select: {
          id: true,
          orderNumber: true,
          totalBdt: true,
          courierName: true,
          payments: { select: { status: true, amountBdt: true } },
        },
      });

      if (!order) {
        throw new OrderDomainError(404, "ORDER_NOT_FOUND", "Order not found.");
      }

      const summary = computePaymentSummary(order.totalBdt, order.payments);

      if (input.status === "REFUNDED" && input.amountBdt > summary.paidBdt) {
        throw new OrderDomainError(
          400,
          "INVALID_REFUND_AMOUNT",
          `Refund amount (৳${input.amountBdt}) cannot exceed verified payments (৳${summary.paidBdt}).`,
        );
      }

      let holderType: MoneyHolderType;
      let holderUserId: string | null = null;
      let verifiedById: string | null = null;
      let verifiedAt: Date | null = null;
      let receivedAt: Date | null = null;
      const now = new Date();

      if (input.status === "VERIFIED" || input.status === "REFUNDED") {
        const partner = await requireActiveOwnerPartner(
          tx,
          input.receivedByPartnerId!,
        );
        holderType = "PARTNER";
        holderUserId = partner.id;
        verifiedById = actorUserId;
        verifiedAt = now;
        receivedAt = now;
      } else if (input.status === "DUE_FROM_COURIER") {
        holderType = "COURIER";
      } else if (input.status === "DUE_FROM_CUSTOMER") {
        holderType = "CUSTOMER_DUE";
      } else {
        holderType = "PARTNER";
      }

      const payment = await tx.payment.create({
        data: {
          orderId: order.id,
          method: input.method,
          purpose: input.purpose,
          status: input.status,
          amountBdt: input.amountBdt,
          transactionId: input.transactionId ?? null,
          senderNumber: input.senderNumber ?? null,
          holderType,
          holderUserId,
          courierName:
            holderType === "COURIER"
              ? (input.courierName ?? order.courierName ?? "Pathao")
              : null,
          verifiedById,
          verifiedAt,
          receivedAt,
          notes: input.notes ?? null,
        },
      });

      await tx.auditLog.create({
        data: {
          actorUserId,
          entityType: "PAYMENT",
          entityId: payment.id,
          action: "PAYMENT_RECORD",
          afterData: {
            orderId: order.id,
            orderNumber: order.orderNumber,
            method: payment.method,
            purpose: payment.purpose,
            status: payment.status,
            amountBdt: payment.amountBdt,
            holderType: payment.holderType,
            holderUserId: payment.holderUserId,
          },
          reason: input.notes ?? null,
        },
      });
    });
  } catch (err) {
    if (isUniqueConstraintOn(err, "transactionId")) {
      throw new OrderDomainError(
        409,
        "DUPLICATE_TRANSACTION_ID",
        "This transaction ID has already been recorded on another payment.",
      );
    }
    throw err;
  }

  return { order: await getAdminOrderById(orderId) };
}

/**
 * Verify or reject a pending bKash/Nagad payment
 * (PATCH /api/admin/orders/:id/payments/:paymentId/verify).
 */
export async function verifyAdminOrderPayment(
  orderId: string,
  paymentId: string,
  input: VerifyPaymentInput,
  actorUserId: string,
) {
  await prisma.$transaction(async (tx) => {
    const payment = await tx.payment.findFirst({
      where: { id: paymentId, orderId },
    });

    if (!payment) {
      throw new OrderDomainError(
        404,
        "PAYMENT_NOT_FOUND",
        "Payment record not found for this order.",
      );
    }

    if (payment.status !== "PENDING_VERIFICATION") {
      throw new OrderDomainError(
        409,
        "INVALID_PAYMENT_STATE",
        `Payment is already ${payment.status} and cannot be verified or rejected.`,
      );
    }

    const now = new Date();

    if (input.decision === "VERIFY") {
      const partner = await requireActiveOwnerPartner(
        tx,
        input.receivedByPartnerId!,
      );

      await tx.payment.update({
        where: { id: payment.id },
        data: {
          status: "VERIFIED",
          holderType: "PARTNER",
          holderUserId: partner.id,
          verifiedById: actorUserId,
          verifiedAt: now,
          receivedAt: now,
          notes: input.note ?? payment.notes,
        },
      });

      await tx.auditLog.create({
        data: {
          actorUserId,
          entityType: "PAYMENT",
          entityId: payment.id,
          action: "PAYMENT_VERIFY",
          beforeData: {
            status: payment.status,
            holderUserId: payment.holderUserId,
          },
          afterData: {
            status: "VERIFIED",
            holderUserId: partner.id,
            amountBdt: payment.amountBdt,
          },
          reason: input.note ?? null,
        },
      });
    } else {
      await tx.payment.update({
        where: { id: payment.id },
        data: {
          status: "REJECTED",
          verifiedById: actorUserId,
          verifiedAt: now,
          notes: input.note ?? payment.notes,
        },
      });

      await tx.auditLog.create({
        data: {
          actorUserId,
          entityType: "PAYMENT",
          entityId: payment.id,
          action: "PAYMENT_REJECT",
          beforeData: { status: payment.status },
          afterData: { status: "REJECTED", amountBdt: payment.amountBdt },
          reason: input.note ?? null,
        },
      });
    }
  });

  return { order: await getAdminOrderById(orderId) };
}

/**
 * Settle DUE_FROM_COURIER or DUE_FROM_CUSTOMER payment into partner custody
 * (PATCH /api/admin/orders/:id/payments/:paymentId/settle).
 */
export async function settleAdminOrderPayment(
  orderId: string,
  paymentId: string,
  input: SettlePaymentInput,
  actorUserId: string,
) {
  try {
    await prisma.$transaction(async (tx) => {
      const payment = await tx.payment.findFirst({
        where: { id: paymentId, orderId },
      });

      if (!payment) {
        throw new OrderDomainError(
          404,
          "PAYMENT_NOT_FOUND",
          "Payment record not found for this order.",
        );
      }

      if (
        payment.status !== "DUE_FROM_COURIER" &&
        payment.status !== "DUE_FROM_CUSTOMER"
      ) {
        throw new OrderDomainError(
          409,
          "INVALID_PAYMENT_STATE",
          "Only DUE_FROM_COURIER or DUE_FROM_CUSTOMER payments can be settled.",
        );
      }

      const partner = await requireActiveOwnerPartner(
        tx,
        input.receivedByPartnerId,
      );
      const now = new Date();

      await tx.payment.update({
        where: { id: payment.id },
        data: {
          status: "VERIFIED",
          method: input.method,
          holderType: "PARTNER",
          holderUserId: partner.id,
          transactionId: input.transactionId ?? payment.transactionId,
          verifiedById: actorUserId,
          verifiedAt: now,
          receivedAt: now,
          notes: input.notes ?? payment.notes,
        },
      });

      await tx.auditLog.create({
        data: {
          actorUserId,
          entityType: "PAYMENT",
          entityId: payment.id,
          action: "PAYMENT_SETTLE",
          beforeData: {
            status: payment.status,
            holderType: payment.holderType,
          },
          afterData: {
            status: "VERIFIED",
            method: input.method,
            holderType: "PARTNER",
            holderUserId: partner.id,
            amountBdt: payment.amountBdt,
          },
          reason: input.notes ?? null,
        },
      });
    });
  } catch (err) {
    if (isUniqueConstraintOn(err, "transactionId")) {
      throw new OrderDomainError(
        409,
        "DUPLICATE_TRANSACTION_ID",
        "This transaction ID has already been recorded on another payment.",
      );
    }
    throw err;
  }

  return { order: await getAdminOrderById(orderId) };
}

/**
 * Update admin notes / courier / tracking number without status change
 * (PATCH /api/admin/orders/:id/notes).
 */
export async function updateAdminOrderNotes(
  orderId: string,
  input: AdminUpdateOrderNotesInput,
  actorUserId: string,
) {
  await prisma.$transaction(async (tx) => {
    const existing = await tx.order.findUnique({
      where: { id: orderId },
      select: {
        id: true,
        adminNote: true,
        courierName: true,
        trackingNumber: true,
      },
    });

    if (!existing) {
      throw new OrderDomainError(404, "ORDER_NOT_FOUND", "Order not found.");
    }

    const data: Prisma.OrderUpdateInput = {};
    if (input.adminNote !== undefined) data.adminNote = input.adminNote;
    if (input.courierName !== undefined) data.courierName = input.courierName;
    if (input.trackingNumber !== undefined) {
      data.trackingNumber = input.trackingNumber;
    }

    const updated = await tx.order.update({
      where: { id: orderId },
      data,
      select: {
        adminNote: true,
        courierName: true,
        trackingNumber: true,
      },
    });

    await tx.auditLog.create({
      data: {
        actorUserId,
        entityType: "ORDER",
        entityId: existing.id,
        action: "ORDER_NOTES_UPDATE",
        beforeData: {
          adminNote: existing.adminNote,
          courierName: existing.courierName,
          trackingNumber: existing.trackingNumber,
        },
        afterData: updated,
      },
    });
  });

  return { order: await getAdminOrderById(orderId) };
}
