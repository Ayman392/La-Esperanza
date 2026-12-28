import { randomBytes } from "node:crypto";
import { prisma } from "../db/prisma.js";
import type {
  Prisma,
  Product,
  ProductVariant,
  VariantSize,
} from "../generated/prisma/client.js";
import {
  DEFAULT_VARIANT_PRICES_BDT,
  type ListProductsQuery,
  MAX_PRODUCT_PHOTOS,
  OCCASION_PRESETS,
  type ProductPayloadInput,
  SEASON_PRESETS,
  VARIANT_SIZE_LABELS,
  VARIANT_SIZE_ORDER,
} from "./product-schemas.js";

const SKU_SIZE_CODE: Record<VariantSize, string> = {
  BOTTLE_15ML: "15ML",
  BOTTLE_30ML: "30ML",
  TESTER_1_5ML: "1_5ML",
};

export interface AdminVariantDto {
  id: string;
  sku: string;
  sizeType: VariantSize;
  sizeLabel: string;
  priceBdt: number;
  costBdt: number | null;
  stockOnHand: number;
  stockReserved: number;
  isActive: boolean;
}

export interface AdminProductDto {
  id: string;
  slug: string;
  name: string;
  inspiredBy: string;
  gender: Product["gender"];
  concentration: string;
  description: string | null;
  topNotes: string[];
  heartNotes: string[];
  baseNotes: string[];
  longevity: string | null;
  projection: string | null;
  seasons: string[];
  occasions: string[];
  imageUrls: string[];
  isActive: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
  variants: AdminVariantDto[];
}

export const ADMIN_PRODUCT_DEFAULTS = {
  pricesBdt: DEFAULT_VARIANT_PRICES_BDT,
  sizeLabels: VARIANT_SIZE_LABELS,
  seasons: SEASON_PRESETS,
  occasions: OCCASION_PRESETS,
  maxPhotos: MAX_PRODUCT_PHOTOS,
} as const;

type ProductWithVariants = Product & { variants: ProductVariant[] };

function sortVariants(variants: ProductVariant[]): ProductVariant[] {
  const rank = new Map<VariantSize, number>(
    VARIANT_SIZE_ORDER.map((size, idx) => [size, idx]),
  );
  return [...variants].sort(
    (a, b) => (rank.get(a.sizeType) ?? 99) - (rank.get(b.sizeType) ?? 99),
  );
}

function toAdminProductDto(record: ProductWithVariants): AdminProductDto {
  return {
    id: record.id,
    slug: record.slug,
    name: record.name,
    inspiredBy: record.inspiredBy,
    gender: record.gender,
    concentration: record.concentration,
    description: record.description,
    topNotes: record.topNotes,
    heartNotes: record.heartNotes,
    baseNotes: record.baseNotes,
    longevity: record.longevity,
    projection: record.projection,
    seasons: record.seasons,
    occasions: record.occasions,
    imageUrls: record.imageUrls,
    isActive: record.isActive,
    sortOrder: record.sortOrder,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
    variants: sortVariants(record.variants).map((v) => ({
      id: v.id,
      sku: v.sku,
      sizeType: v.sizeType,
      sizeLabel: v.sizeLabel,
      priceBdt: v.priceBdt,
      costBdt: v.costBdt,
      stockOnHand: v.stockOnHand,
      stockReserved: v.stockReserved,
      isActive: v.isActive,
    })),
  };
}

function toAuditSnapshot(dto: AdminProductDto): Prisma.InputJsonValue {
  return {
    slug: dto.slug,
    name: dto.name,
    inspiredBy: dto.inspiredBy,
    gender: dto.gender,
    concentration: dto.concentration,
    description: dto.description,
    topNotes: dto.topNotes,
    heartNotes: dto.heartNotes,
    baseNotes: dto.baseNotes,
    longevity: dto.longevity,
    projection: dto.projection,
    seasons: dto.seasons,
    occasions: dto.occasions,
    imageUrls: dto.imageUrls,
    isActive: dto.isActive,
    sortOrder: dto.sortOrder,
    variants: dto.variants.map((v) => ({
      sizeType: v.sizeType,
      sku: v.sku,
      priceBdt: v.priceBdt,
      costBdt: v.costBdt,
      isActive: v.isActive,
    })),
  };
}

function slugifyName(name: string): string {
  const base = name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  return base || `perfume-${randomBytes(3).toString("hex")}`;
}

async function generateUniqueSlug(
  tx: Prisma.TransactionClient,
  name: string,
): Promise<string> {
  const base = slugifyName(name);
  let candidate = base;
  for (let suffix = 2; suffix <= 50; suffix += 1) {
    const existing = await tx.product.findUnique({
      where: { slug: candidate },
      select: { id: true },
    });
    if (!existing) {
      return candidate;
    }
    candidate = `${base}-${suffix}`;
  }
  return `${base}-${randomBytes(3).toString("hex")}`;
}

async function generateUniqueSku(
  tx: Prisma.TransactionClient,
  slug: string,
  sizeType: VariantSize,
): Promise<string> {
  const slugCode = slug
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 24);
  const base = `LE-${slugCode || "SCENT"}-${SKU_SIZE_CODE[sizeType]}`;
  let candidate = base;
  for (let suffix = 2; suffix <= 50; suffix += 1) {
    const existing = await tx.productVariant.findUnique({
      where: { sku: candidate },
      select: { id: true },
    });
    if (!existing) {
      return candidate;
    }
    candidate = `${base}-${suffix}`;
  }
  return `${base}-${randomBytes(2).toString("hex").toUpperCase()}`;
}

export async function listAdminProducts(query: ListProductsQuery) {
  const where: Prisma.ProductWhereInput = {};

  if (query.status === "active") {
    where.isActive = true;
  } else if (query.status === "inactive") {
    where.isActive = false;
  }

  if (query.gender !== "ALL") {
    where.gender = query.gender;
  }

  if (query.q && query.q.length > 0) {
    where.OR = [
      { name: { contains: query.q, mode: "insensitive" } },
      { inspiredBy: { contains: query.q, mode: "insensitive" } },
      { slug: { contains: query.q, mode: "insensitive" } },
    ];
  }

  const skip = (query.page - 1) * query.pageSize;

  const [total, records] = await Promise.all([
    prisma.product.count({ where }),
    prisma.product.findMany({
      where,
      include: { variants: true },
      orderBy: [{ sortOrder: "asc" }, { createdAt: "desc" }],
      skip,
      take: query.pageSize,
    }),
  ]);

  return {
    items: records.map(toAdminProductDto),
    total,
    page: query.page,
    pageSize: query.pageSize,
    totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
    defaults: ADMIN_PRODUCT_DEFAULTS,
  };
}

export async function getAdminProductById(
  id: string,
): Promise<AdminProductDto | null> {
  const record = await prisma.product.findUnique({
    where: { id },
    include: { variants: true },
  });
  return record ? toAdminProductDto(record) : null;
}

export async function createAdminProduct(
  input: ProductPayloadInput,
  actorUserId: string,
): Promise<AdminProductDto> {
  return prisma.$transaction(async (tx) => {
    const slug = await generateUniqueSlug(tx, input.name);

    const variantCreateData = await Promise.all(
      VARIANT_SIZE_ORDER.map(async (sizeType) => {
        const match = input.variants.find((v) => v.sizeType === sizeType);
        if (!match) {
          throw new Error(`Missing variant for size ${sizeType}`);
        }
        const sku = await generateUniqueSku(tx, slug, sizeType);
        return {
          sku,
          sizeType,
          sizeLabel: VARIANT_SIZE_LABELS[sizeType],
          priceBdt: match.priceBdt,
          costBdt: match.costBdt,
          stockOnHand: 0,
          stockReserved: 0,
          isActive: match.isActive,
        };
      }),
    );

    const created = await tx.product.create({
      data: {
        slug,
        name: input.name,
        inspiredBy: input.inspiredBy,
        gender: input.gender,
        concentration: input.concentration,
        description: input.description,
        topNotes: input.topNotes,
        heartNotes: input.heartNotes,
        baseNotes: input.baseNotes,
        longevity: input.longevity,
        projection: input.projection,
        seasons: input.seasons,
        occasions: input.occasions,
        imageUrls: input.imageUrls,
        isActive: input.isActive ?? true,
        sortOrder: input.sortOrder ?? 0,
        variants: {
          create: variantCreateData,
        },
      },
      include: { variants: true },
    });

    const dto = toAdminProductDto(created);

    await tx.auditLog.create({
      data: {
        actorUserId,
        entityType: "PRODUCT",
        entityId: created.id,
        action: "CREATE",
        afterData: toAuditSnapshot(dto),
      },
    });

    return dto;
  });
}

export async function updateAdminProduct(
  id: string,
  input: ProductPayloadInput,
  actorUserId: string,
): Promise<AdminProductDto | null> {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.product.findUnique({
      where: { id },
      include: { variants: true },
    });
    if (!existing) {
      return null;
    }

    const beforeDto = toAdminProductDto(existing);
    const existingBySize = new Map<VariantSize, ProductVariant>(
      existing.variants.map((v) => [v.sizeType, v]),
    );

    await tx.product.update({
      where: { id },
      data: {
        name: input.name,
        inspiredBy: input.inspiredBy,
        gender: input.gender,
        concentration: input.concentration,
        description: input.description,
        topNotes: input.topNotes,
        heartNotes: input.heartNotes,
        baseNotes: input.baseNotes,
        longevity: input.longevity,
        projection: input.projection,
        seasons: input.seasons,
        occasions: input.occasions,
        imageUrls: input.imageUrls,
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        ...(input.sortOrder !== undefined ? { sortOrder: input.sortOrder } : {}),
      },
    });

    const variantAuditEntries: Prisma.AuditLogCreateManyInput[] = [];

    for (const sizeType of VARIANT_SIZE_ORDER) {
      const incoming = input.variants.find((v) => v.sizeType === sizeType);
      if (!incoming) continue;

      const current = existingBySize.get(sizeType);
      if (current) {
        // Strictly update pricing/cost/status only — NEVER touch stockOnHand or stockReserved.
        await tx.productVariant.update({
          where: { id: current.id },
          data: {
            priceBdt: incoming.priceBdt,
            costBdt: incoming.costBdt,
            isActive: incoming.isActive,
          },
        });

        const priceChanged = current.priceBdt !== incoming.priceBdt;
        const costChanged = current.costBdt !== incoming.costBdt;
        const activeChanged = current.isActive !== incoming.isActive;

        if (priceChanged || costChanged || activeChanged) {
          variantAuditEntries.push({
            actorUserId,
            entityType: "VARIANT",
            entityId: current.id,
            action: priceChanged ? "PRICE_UPDATE" : "UPDATE",
            beforeData: {
              sizeType: current.sizeType,
              priceBdt: current.priceBdt,
              costBdt: current.costBdt,
              isActive: current.isActive,
            },
            afterData: {
              sizeType: current.sizeType,
              priceBdt: incoming.priceBdt,
              costBdt: incoming.costBdt,
              isActive: incoming.isActive,
            },
          });
        }
      } else {
        const sku = await generateUniqueSku(tx, existing.slug, sizeType);
        const createdVariant = await tx.productVariant.create({
          data: {
            productId: existing.id,
            sku,
            sizeType,
            sizeLabel: VARIANT_SIZE_LABELS[sizeType],
            priceBdt: incoming.priceBdt,
            costBdt: incoming.costBdt,
            stockOnHand: 0,
            stockReserved: 0,
            isActive: incoming.isActive,
          },
        });
        variantAuditEntries.push({
          actorUserId,
          entityType: "VARIANT",
          entityId: createdVariant.id,
          action: "CREATE",
          afterData: {
            sizeType: createdVariant.sizeType,
            priceBdt: createdVariant.priceBdt,
            costBdt: createdVariant.costBdt,
            isActive: createdVariant.isActive,
          },
        });
      }
    }

    const updated = await tx.product.findUniqueOrThrow({
      where: { id },
      include: { variants: true },
    });
    const afterDto = toAdminProductDto(updated);

    await tx.auditLog.create({
      data: {
        actorUserId,
        entityType: "PRODUCT",
        entityId: updated.id,
        action: "UPDATE",
        beforeData: toAuditSnapshot(beforeDto),
        afterData: toAuditSnapshot(afterDto),
      },
    });

    if (variantAuditEntries.length > 0) {
      await tx.auditLog.createMany({ data: variantAuditEntries });
    }

    return afterDto;
  });
}

export async function setAdminProductStatus(
  id: string,
  isActive: boolean,
  actorUserId: string,
): Promise<AdminProductDto | null> {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.product.findUnique({
      where: { id },
      include: { variants: true },
    });
    if (!existing) {
      return null;
    }

    const updated = await tx.product.update({
      where: { id },
      data: { isActive },
      include: { variants: true },
    });

    if (existing.isActive !== isActive) {
      await tx.auditLog.create({
        data: {
          actorUserId,
          entityType: "PRODUCT",
          entityId: updated.id,
          action: isActive ? "REACTIVATE" : "DEACTIVATE",
          beforeData: { isActive: existing.isActive },
          afterData: { isActive },
        },
      });
    }

    return toAdminProductDto(updated);
  });
}
