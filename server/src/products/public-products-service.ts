import { prisma } from "../db/prisma.js";
import type {
  PerfumeGender,
  Prisma,
  VariantSize,
} from "../generated/prisma/client.js";
import { VARIANT_SIZE_ORDER } from "./product-schemas.js";
import type { PublicListProductsQuery } from "./public-products-schemas.js";

export interface PublicProductVariantDto {
  id: string;
  sku: string;
  sizeType: VariantSize;
  sizeLabel: string;
  priceBdt: number;
  inStock: boolean;
}

export interface PublicProductDto {
  id: string;
  slug: string;
  name: string;
  inspiredBy: string;
  gender: PerfumeGender;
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
  inStock: boolean;
  variants: PublicProductVariantDto[];
}

export interface PublicProductListResponse {
  items: PublicProductDto[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

/**
 * Explicit Prisma select projection for public storefront queries.
 * Intentionally excludes costBdt, lowStockThreshold, and internal timestamps.
 * stockOnHand and stockReserved are read strictly on the server to compute
 * boolean availability and are never serialized to clients.
 */
const PUBLIC_PRODUCT_SELECT = {
  id: true,
  slug: true,
  name: true,
  inspiredBy: true,
  gender: true,
  concentration: true,
  description: true,
  topNotes: true,
  heartNotes: true,
  baseNotes: true,
  longevity: true,
  projection: true,
  seasons: true,
  occasions: true,
  imageUrls: true,
  variants: {
    where: { isActive: true },
    select: {
      id: true,
      sku: true,
      sizeType: true,
      sizeLabel: true,
      priceBdt: true,
      stockOnHand: true,
      stockReserved: true,
    },
  },
} as const satisfies Prisma.ProductSelect;

type SelectedPublicProduct = Prisma.ProductGetPayload<{
  select: typeof PUBLIC_PRODUCT_SELECT;
}>;

const VARIANT_RANK = new Map<VariantSize, number>(
  VARIANT_SIZE_ORDER.map((size, idx) => [size, idx]),
);

function toPublicProductDto(record: SelectedPublicProduct): PublicProductDto {
  const variants: PublicProductVariantDto[] = [...record.variants]
    .sort(
      (a, b) =>
        (VARIANT_RANK.get(a.sizeType) ?? 99) -
        (VARIANT_RANK.get(b.sizeType) ?? 99),
    )
    .map((variant) => {
      const available = Math.max(0, variant.stockOnHand - variant.stockReserved);
      return {
        id: variant.id,
        sku: variant.sku,
        sizeType: variant.sizeType,
        sizeLabel: variant.sizeLabel,
        priceBdt: variant.priceBdt,
        inStock: available > 0,
      };
    });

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
    inStock: variants.some((v) => v.inStock),
    variants,
  };
}

export async function listPublicProducts(
  query: PublicListProductsQuery,
): Promise<PublicProductListResponse> {
  const where: Prisma.ProductWhereInput = {
    isActive: true,
  };

  if (query.gender !== "ALL") {
    where.gender = query.gender;
  }

  if (query.q) {
    where.OR = [
      { name: { contains: query.q, mode: "insensitive" } },
      { inspiredBy: { contains: query.q, mode: "insensitive" } },
    ];
  }

  const skip = (query.page - 1) * query.pageSize;

  const [total, records] = await Promise.all([
    prisma.product.count({ where }),
    prisma.product.findMany({
      where,
      select: PUBLIC_PRODUCT_SELECT,
      orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
      skip,
      take: query.pageSize,
    }),
  ]);

  return {
    items: records.map(toPublicProductDto),
    total,
    page: query.page,
    pageSize: query.pageSize,
    totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
  };
}

export async function getPublicProductBySlug(
  slug: string,
): Promise<PublicProductDto | null> {
  const record = await prisma.product.findFirst({
    where: {
      slug: slug.toLowerCase(),
      isActive: true,
    },
    select: PUBLIC_PRODUCT_SELECT,
  });

  return record ? toPublicProductDto(record) : null;
}
