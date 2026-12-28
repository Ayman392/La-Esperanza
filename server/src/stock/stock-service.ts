import { createHash } from "node:crypto";
import { prisma } from "../db/prisma.js";
import {
  Prisma,
  type StockMovementType,
  type VariantSize,
} from "../generated/prisma/client.js";
import { VARIANT_SIZE_ORDER } from "../products/product-schemas.js";
import {
  type AdjustStockInput,
  dhakaDateToUtcDate,
  type FillBatchInput,
  getTodayDhakaDateString,
  type StockMovementsQuery,
  type StockOverviewQuery,
  type SuggestBatchNumberQuery,
} from "./stock-schemas.js";

const BATCH_SIZE_CODE: Record<VariantSize, string> = {
  BOTTLE_15ML: "15",
  BOTTLE_30ML: "30",
  TESTER_1_5ML: "1.5",
};

export class StockDomainError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export interface StockSummaryDto {
  lowStockCount: number;
  totalOnHand: number;
  totalReserved: number;
  totalAvailable: number;
  activeVariantCount: number;
}

export interface StockBatchDto {
  id: string;
  batchNumber: string;
  variantId: string;
  initialQty: number;
  remainingQty: number;
  filledAt: string;
  filledAtDhaka: string;
  notes: string | null;
  createdAt: string;
}

export interface StockVariantRowDto {
  variantId: string;
  productId: string;
  productName: string;
  productSlug: string;
  inspiredBy: string;
  productIsActive: boolean;
  sku: string;
  sizeType: VariantSize;
  sizeLabel: string;
  variantIsActive: boolean;
  stockOnHand: number;
  stockReserved: number;
  availableStock: number;
  lowStockThreshold: number;
  isLowStock: boolean;
  batches: StockBatchDto[];
}

export interface StockMovementDto {
  id: string;
  variantId: string;
  productName: string;
  sizeLabel: string;
  sku: string;
  batchId: string | null;
  batchNumber: string | null;
  type: StockMovementType;
  quantityDelta: number;
  reservedDelta: number;
  reason: string | null;
  actorName: string | null;
  createdAt: string;
}

function formatDhakaDate(date: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Dhaka",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

function computePayloadHash(payload: Record<string, unknown>): string {
  return createHash("sha256").update(JSON.stringify(payload)).digest("hex");
}

function formatProductBatchPrefix(slugOrName: string): string {
  const clean = slugOrName
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 16);
  return clean || "SCENT";
}

function isUniqueConstraintError(
  err: unknown,
  fieldHint: string,
): boolean {
  if (!(err instanceof Prisma.PrismaClientKnownRequestError)) {
    return false;
  }
  if (err.code !== "P2002") return false;
  const target = err.meta?.target;
  if (Array.isArray(target)) {
    return target.some((t) => String(t).includes(fieldHint));
  }
  if (typeof target === "string") {
    return target.includes(fieldHint);
  }
  // Driver adapters sometimes include constraint name in driverAdapterError / message
  return err.message.includes(fieldHint);
}

function toBatchDto(b: {
  id: string;
  batchNumber: string;
  variantId: string;
  initialQty: number;
  remainingQty: number;
  filledAt: Date;
  notes: string | null;
  createdAt: Date;
}): StockBatchDto {
  return {
    id: b.id,
    batchNumber: b.batchNumber,
    variantId: b.variantId,
    initialQty: b.initialQty,
    remainingQty: b.remainingQty,
    filledAt: b.filledAt.toISOString(),
    filledAtDhaka: formatDhakaDate(b.filledAt),
    notes: b.notes,
    createdAt: b.createdAt.toISOString(),
  };
}

export async function getAdminStockSummary(): Promise<StockSummaryDto> {
  const rows = await prisma.$queryRaw<StockSummaryDto[]>`
    SELECT
      COUNT(*) FILTER (WHERE (v."stockOnHand" - v."stockReserved") <= v."lowStockThreshold")::int AS "lowStockCount",
      COALESCE(SUM(v."stockOnHand"), 0)::int AS "totalOnHand",
      COALESCE(SUM(v."stockReserved"), 0)::int AS "totalReserved",
      COALESCE(SUM(v."stockOnHand" - v."stockReserved"), 0)::int AS "totalAvailable",
      COUNT(*)::int AS "activeVariantCount"
    FROM "ProductVariant" v
    INNER JOIN "Product" p ON p."id" = v."productId"
    WHERE v."isActive" = true AND p."isActive" = true
  `;

  return (
    rows[0] ?? {
      lowStockCount: 0,
      totalOnHand: 0,
      totalReserved: 0,
      totalAvailable: 0,
      activeVariantCount: 0,
    }
  );
}

export async function listAdminStockOverview(query: StockOverviewQuery) {
  const where: Prisma.ProductVariantWhereInput = {};

  if (!query.includeInactive) {
    where.isActive = true;
    where.product = { isActive: true };
  }

  if (query.sizeType !== "ALL") {
    where.sizeType = query.sizeType;
  }

  if (query.q && query.q.length > 0) {
    where.OR = [
      { sku: { contains: query.q, mode: "insensitive" } },
      { product: { name: { contains: query.q, mode: "insensitive" } } },
      { product: { inspiredBy: { contains: query.q, mode: "insensitive" } } },
    ];
  }

  const [summary, allMatching] = await Promise.all([
    getAdminStockSummary(),
    prisma.productVariant.findMany({
      where,
      include: {
        product: {
          select: {
            id: true,
            name: true,
            slug: true,
            inspiredBy: true,
            isActive: true,
            sortOrder: true,
          },
        },
        batches: {
          orderBy: [{ filledAt: "desc" }, { createdAt: "desc" }],
          take: 30,
        },
      },
    }),
  ]);

  const sizeRank = new Map<VariantSize, number>(
    VARIANT_SIZE_ORDER.map((s, idx) => [s, idx]),
  );

  const mapped: StockVariantRowDto[] = allMatching
    .map((v) => {
      const available = v.stockOnHand - v.stockReserved;
      const activeForAlert = v.isActive && v.product.isActive;
      const isLowStock = activeForAlert && available <= v.lowStockThreshold;
      return {
        variantId: v.id,
        productId: v.product.id,
        productName: v.product.name,
        productSlug: v.product.slug,
        inspiredBy: v.product.inspiredBy,
        productIsActive: v.product.isActive,
        sku: v.sku,
        sizeType: v.sizeType,
        sizeLabel: v.sizeLabel,
        variantIsActive: v.isActive,
        stockOnHand: v.stockOnHand,
        stockReserved: v.stockReserved,
        availableStock: available,
        lowStockThreshold: v.lowStockThreshold,
        isLowStock,
        batches: v.batches.map(toBatchDto),
      };
    })
    .filter((row) => (!query.lowStockOnly ? true : row.isLowStock))
    .sort((a, b) => {
      if (a.isLowStock !== b.isLowStock) return a.isLowStock ? -1 : 1;
      const nameCmp = a.productName.localeCompare(b.productName);
      if (nameCmp !== 0) return nameCmp;
      return (sizeRank.get(a.sizeType) ?? 99) - (sizeRank.get(b.sizeType) ?? 99);
    });

  const total = mapped.length;
  const totalPages = Math.max(1, Math.ceil(total / query.pageSize));
  const start = (query.page - 1) * query.pageSize;
  const items = mapped.slice(start, start + query.pageSize);

  return {
    items,
    total,
    page: query.page,
    pageSize: query.pageSize,
    totalPages,
    summary,
    todayDhaka: getTodayDhakaDateString(),
  };
}

export async function suggestNextBatchNumber(
  query: SuggestBatchNumberQuery,
): Promise<{ batchNumber: string; date: string }> {
  const variant = await prisma.productVariant.findUnique({
    where: { id: query.variantId },
    select: {
      sizeType: true,
      product: { select: { slug: true, name: true } },
    },
  });

  if (!variant) {
    throw new StockDomainError(404, "VARIANT_NOT_FOUND", "Variant not found.");
  }

  const productCode = formatProductBatchPrefix(
    variant.product.slug || variant.product.name,
  );
  const sizeCode = BATCH_SIZE_CODE[variant.sizeType];
  const compactDate = query.date.replaceAll("-", "");
  const prefix = `${productCode}-${sizeCode}-${compactDate}-`;

  const existing = await prisma.batch.findMany({
    where: { batchNumber: { startsWith: prefix } },
    select: { batchNumber: true },
  });

  const usedNumbers = new Set(existing.map((b) => b.batchNumber));
  for (let seq = 1; seq <= 999; seq += 1) {
    const candidate = `${prefix}${String(seq).padStart(2, "0")}`;
    if (!usedNumbers.has(candidate)) {
      return { batchNumber: candidate, date: query.date };
    }
  }

  return {
    batchNumber: `${prefix}${Date.now().toString().slice(-4)}`,
    date: query.date,
  };
}

async function resolveExistingIdempotentMovement(
  idempotencyKey: string,
  expectedHash: string,
) {
  const existing = await prisma.stockMovement.findUnique({
    where: { idempotencyKey },
    include: {
      batch: true,
      variant: {
        select: {
          id: true,
          stockOnHand: true,
          stockReserved: true,
          lowStockThreshold: true,
        },
      },
    },
  });

  if (!existing) return null;

  if (!existing.idempotencyHash || existing.idempotencyHash !== expectedHash) {
    throw new StockDomainError(
      409,
      "IDEMPOTENCY_KEY_CONFLICT",
      "This idempotency key was already used with different data.",
    );
  }

  return {
    replayed: true,
    movementId: existing.id,
    batch: existing.batch ? toBatchDto(existing.batch) : null,
    variant: {
      id: existing.variant.id,
      stockOnHand: existing.variant.stockOnHand,
      stockReserved: existing.variant.stockReserved,
      availableStock:
        existing.variant.stockOnHand - existing.variant.stockReserved,
      lowStockThreshold: existing.variant.lowStockThreshold,
    },
  };
}

export async function recordFilledBatch(
  input: FillBatchInput,
  actorUserId: string,
) {
  const payloadHash = computePayloadHash({
    op: "BATCH_FILL",
    variantId: input.variantId,
    batchNumber: input.batchNumber,
    quantity: input.quantity,
    filledAt: input.filledAt,
    notes: input.notes,
  });

  const existingReplay = await resolveExistingIdempotentMovement(
    input.idempotencyKey,
    payloadHash,
  );
  if (existingReplay) {
    return existingReplay;
  }

  try {
    return await prisma.$transaction(async (tx) => {
      // Lock the variant row so concurrent fills/adjustments cannot drift stockOnHand
      const lockedRows = await tx.$queryRaw<
        Array<{
          id: string;
          stockOnHand: number;
          stockReserved: number;
          lowStockThreshold: number;
        }>
      >`
        SELECT "id", "stockOnHand", "stockReserved", "lowStockThreshold"
        FROM "ProductVariant"
        WHERE "id" = ${input.variantId}
        FOR UPDATE
      `;

      const variant = lockedRows[0];
      if (!variant) {
        throw new StockDomainError(
          404,
          "VARIANT_NOT_FOUND",
          "Selected perfume size was not found.",
        );
      }

      const filledAtDate = dhakaDateToUtcDate(input.filledAt);
      const batch = await tx.batch.create({
        data: {
          batchNumber: input.batchNumber,
          variantId: variant.id,
          initialQty: input.quantity,
          remainingQty: input.quantity,
          filledAt: filledAtDate,
          notes: input.notes,
          createdById: actorUserId,
        },
      });

      const updatedVariant = await tx.productVariant.update({
        where: { id: variant.id },
        data: {
          stockOnHand: variant.stockOnHand + input.quantity,
        },
        select: {
          id: true,
          stockOnHand: true,
          stockReserved: true,
          lowStockThreshold: true,
        },
      });

      const movement = await tx.stockMovement.create({
        data: {
          variantId: variant.id,
          batchId: batch.id,
          type: "BATCH_FILL",
          quantityDelta: input.quantity,
          reservedDelta: 0,
          reason: input.notes ?? "Batch filled",
          idempotencyKey: input.idempotencyKey,
          idempotencyHash: payloadHash,
          createdById: actorUserId,
        },
      });

      await tx.auditLog.create({
        data: {
          actorUserId,
          entityType: "BATCH",
          entityId: batch.id,
          action: "BATCH_FILL",
          beforeData: {
            variantId: variant.id,
            stockOnHand: variant.stockOnHand,
            stockReserved: variant.stockReserved,
          },
          afterData: {
            batchNumber: batch.batchNumber,
            variantId: variant.id,
            quantity: input.quantity,
            filledAt: input.filledAt,
            stockOnHand: updatedVariant.stockOnHand,
            stockReserved: updatedVariant.stockReserved,
          },
          reason: input.notes,
        },
      });

      return {
        replayed: false,
        movementId: movement.id,
        batch: toBatchDto(batch),
        variant: {
          id: updatedVariant.id,
          stockOnHand: updatedVariant.stockOnHand,
          stockReserved: updatedVariant.stockReserved,
          availableStock:
            updatedVariant.stockOnHand - updatedVariant.stockReserved,
          lowStockThreshold: updatedVariant.lowStockThreshold,
        },
      };
    });
  } catch (err) {
    if (isUniqueConstraintError(err, "idempotencyKey")) {
      const replay = await resolveExistingIdempotentMovement(
        input.idempotencyKey,
        payloadHash,
      );
      if (replay) return replay;
    }
    if (isUniqueConstraintError(err, "batchNumber")) {
      // Handle simultaneous double-click where batchNumber collided right before idempotencyKey
      const replay = await resolveExistingIdempotentMovement(
        input.idempotencyKey,
        payloadHash,
      );
      if (replay) return replay;
      throw new StockDomainError(
        409,
        "DUPLICATE_BATCH_NUMBER",
        `Batch number "${input.batchNumber}" already exists. Choose a unique batch number.`,
      );
    }
    throw err;
  }
}

export async function adjustOrWriteOffStock(
  input: AdjustStockInput,
  actorUserId: string,
) {
  const payloadHash = computePayloadHash({
    op: "STOCK_ADJUST",
    batchId: input.batchId,
    type: input.type,
    quantityDelta: input.quantityDelta,
    reason: input.reason,
  });

  const existingReplay = await resolveExistingIdempotentMovement(
    input.idempotencyKey,
    payloadHash,
  );
  if (existingReplay) {
    return existingReplay;
  }

  try {
    return await prisma.$transaction(async (tx) => {
      const batchRows = await tx.$queryRaw<
        Array<{
          id: string;
          batchNumber: string;
          variantId: string;
          initialQty: number;
          remainingQty: number;
          filledAt: Date;
          notes: string | null;
          createdAt: Date;
        }>
      >`
        SELECT "id", "batchNumber", "variantId", "initialQty", "remainingQty", "filledAt", "notes", "createdAt"
        FROM "Batch"
        WHERE "id" = ${input.batchId}
        FOR UPDATE
      `;

      const batch = batchRows[0];
      if (!batch) {
        throw new StockDomainError(
          404,
          "BATCH_NOT_FOUND",
          "Selected batch was not found.",
        );
      }

      const variantRows = await tx.$queryRaw<
        Array<{
          id: string;
          stockOnHand: number;
          stockReserved: number;
          lowStockThreshold: number;
        }>
      >`
        SELECT "id", "stockOnHand", "stockReserved", "lowStockThreshold"
        FROM "ProductVariant"
        WHERE "id" = ${batch.variantId}
        FOR UPDATE
      `;

      const variant = variantRows[0];
      if (!variant) {
        throw new StockDomainError(
          404,
          "VARIANT_NOT_FOUND",
          "Parent perfume size was not found.",
        );
      }

      const nextBatchRemaining = batch.remainingQty + input.quantityDelta;
      if (nextBatchRemaining < 0) {
        throw new StockDomainError(
          400,
          "INSUFFICIENT_BATCH_STOCK",
          `Batch "${batch.batchNumber}" only has ${batch.remainingQty} remaining. Stock cannot go negative.`,
        );
      }

      const nextOnHand = variant.stockOnHand + input.quantityDelta;
      if (nextOnHand < 0) {
        throw new StockDomainError(
          400,
          "INSUFFICIENT_STOCK",
          "Stock on hand cannot go negative.",
        );
      }

      if (nextOnHand < variant.stockReserved) {
        throw new StockDomainError(
          400,
          "BELOW_RESERVED_STOCK",
          `Cannot reduce stock below ${variant.stockReserved} reserved bottles (available: ${variant.stockOnHand - variant.stockReserved}).`,
        );
      }

      const updatedBatch = await tx.batch.update({
        where: { id: batch.id },
        data: { remainingQty: nextBatchRemaining },
      });

      const updatedVariant = await tx.productVariant.update({
        where: { id: variant.id },
        data: { stockOnHand: nextOnHand },
        select: {
          id: true,
          stockOnHand: true,
          stockReserved: true,
          lowStockThreshold: true,
        },
      });

      const movement = await tx.stockMovement.create({
        data: {
          variantId: variant.id,
          batchId: batch.id,
          type: input.type,
          quantityDelta: input.quantityDelta,
          reservedDelta: 0,
          reason: input.reason,
          idempotencyKey: input.idempotencyKey,
          idempotencyHash: payloadHash,
          createdById: actorUserId,
        },
      });

      await tx.auditLog.create({
        data: {
          actorUserId,
          entityType: "STOCK",
          entityId: variant.id,
          action: input.type,
          beforeData: {
            batchId: batch.id,
            batchNumber: batch.batchNumber,
            remainingQty: batch.remainingQty,
            stockOnHand: variant.stockOnHand,
            stockReserved: variant.stockReserved,
          },
          afterData: {
            batchId: batch.id,
            batchNumber: batch.batchNumber,
            remainingQty: updatedBatch.remainingQty,
            stockOnHand: updatedVariant.stockOnHand,
            stockReserved: updatedVariant.stockReserved,
          },
          reason: input.reason,
        },
      });

      return {
        replayed: false,
        movementId: movement.id,
        batch: toBatchDto(updatedBatch),
        variant: {
          id: updatedVariant.id,
          stockOnHand: updatedVariant.stockOnHand,
          stockReserved: updatedVariant.stockReserved,
          availableStock:
            updatedVariant.stockOnHand - updatedVariant.stockReserved,
          lowStockThreshold: updatedVariant.lowStockThreshold,
        },
      };
    });
  } catch (err) {
    if (isUniqueConstraintError(err, "idempotencyKey")) {
      const replay = await resolveExistingIdempotentMovement(
        input.idempotencyKey,
        payloadHash,
      );
      if (replay) return replay;
    }
    throw err;
  }
}

export async function updateVariantLowStockThreshold(
  variantId: string,
  lowStockThreshold: number,
  actorUserId: string,
) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.productVariant.findUnique({
      where: { id: variantId },
      select: {
        id: true,
        sku: true,
        stockOnHand: true,
        stockReserved: true,
        lowStockThreshold: true,
      },
    });

    if (!existing) {
      throw new StockDomainError(
        404,
        "VARIANT_NOT_FOUND",
        "Perfume size was not found.",
      );
    }

    const updated = await tx.productVariant.update({
      where: { id: variantId },
      data: { lowStockThreshold },
      select: {
        id: true,
        sku: true,
        stockOnHand: true,
        stockReserved: true,
        lowStockThreshold: true,
      },
    });

    if (existing.lowStockThreshold !== lowStockThreshold) {
      await tx.auditLog.create({
        data: {
          actorUserId,
          entityType: "VARIANT",
          entityId: variantId,
          action: "LOW_STOCK_THRESHOLD_UPDATE",
          beforeData: {
            sku: existing.sku,
            lowStockThreshold: existing.lowStockThreshold,
          },
          afterData: {
            sku: updated.sku,
            lowStockThreshold: updated.lowStockThreshold,
          },
        },
      });
    }

    return {
      id: updated.id,
      stockOnHand: updated.stockOnHand,
      stockReserved: updated.stockReserved,
      availableStock: updated.stockOnHand - updated.stockReserved,
      lowStockThreshold: updated.lowStockThreshold,
    };
  });
}

export async function listAdminStockMovements(query: StockMovementsQuery) {
  const where: Prisma.StockMovementWhereInput = {};

  if (query.type !== "ALL") {
    where.type = query.type;
  }
  if (query.variantId && query.variantId.length > 0) {
    where.variantId = query.variantId;
  }
  if (query.batchId && query.batchId.length > 0) {
    where.batchId = query.batchId;
  }
  if (query.q && query.q.length > 0) {
    where.OR = [
      { reason: { contains: query.q, mode: "insensitive" } },
      { batch: { batchNumber: { contains: query.q, mode: "insensitive" } } },
      { variant: { sku: { contains: query.q, mode: "insensitive" } } },
      {
        variant: {
          product: { name: { contains: query.q, mode: "insensitive" } },
        },
      },
    ];
  }

  const skip = (query.page - 1) * query.pageSize;

  const [total, records] = await Promise.all([
    prisma.stockMovement.count({ where }),
    prisma.stockMovement.findMany({
      where,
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
      orderBy: [{ createdAt: "desc" }],
      skip,
      take: query.pageSize,
    }),
  ]);

  const items: StockMovementDto[] = records.map((m) => ({
    id: m.id,
    variantId: m.variantId,
    productName: m.variant.product.name,
    sizeLabel: m.variant.sizeLabel,
    sku: m.variant.sku,
    batchId: m.batchId,
    batchNumber: m.batch?.batchNumber ?? null,
    type: m.type,
    quantityDelta: m.quantityDelta,
    reservedDelta: m.reservedDelta,
    reason: m.reason,
    actorName: m.createdBy?.name ?? null,
    createdAt: m.createdAt.toISOString(),
  }));

  return {
    items,
    total,
    page: query.page,
    pageSize: query.pageSize,
    totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
  };
}
