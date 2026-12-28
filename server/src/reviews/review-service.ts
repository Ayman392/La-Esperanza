import { prisma } from "../db/prisma.js";
import type { Prisma } from "../generated/prisma/client.js";
import type {
  CreateAdminReviewInput,
  ListAdminReviewsQuery,
  UpdateAdminReviewInput,
} from "./review-schemas.js";

export class ReviewValidationError extends Error {
  readonly status = 400;
}

export interface PublicReviewDto {
  id: string;
  quote: string;
  authorName: string;
  authorMeta: string | null;
  rating: number | null;
  imageUrl: string | null;
  productName: string | null;
}

export interface AdminReviewDto {
  id: string;
  quote: string;
  authorName: string;
  authorMeta: string | null;
  rating: number | null;
  productId: string | null;
  productName: string | null;
  imageUrl: string | null;
  isPublished: boolean;
  isDemo: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface AdminReviewListResponse {
  items: AdminReviewDto[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  summary: {
    totalCount: number;
    publishedCount: number;
    demoCount: number;
  };
  products: Array<{ id: string; name: string }>;
}

const PUBLIC_REVIEW_SELECT = {
  id: true,
  quote: true,
  authorName: true,
  authorMeta: true,
  rating: true,
  imageUrl: true,
  product: {
    select: {
      name: true,
    },
  },
} as const satisfies Prisma.ReviewSelect;

const ADMIN_REVIEW_INCLUDE = {
  product: {
    select: {
      id: true,
      name: true,
    },
  },
} as const satisfies Prisma.ReviewInclude;

type AdminReviewRecord = Prisma.ReviewGetPayload<{
  include: typeof ADMIN_REVIEW_INCLUDE;
}>;

function toAdminReviewDto(record: AdminReviewRecord): AdminReviewDto {
  return {
    id: record.id,
    quote: record.quote,
    authorName: record.authorName,
    authorMeta: record.authorMeta,
    rating: record.rating,
    productId: record.productId,
    productName: record.product?.name ?? null,
    imageUrl: record.imageUrl,
    isPublished: record.isPublished,
    isDemo: record.isDemo,
    sortOrder: record.sortOrder,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

function toAuditSnapshot(dto: AdminReviewDto): Prisma.InputJsonValue {
  return {
    quote: dto.quote,
    authorName: dto.authorName,
    authorMeta: dto.authorMeta,
    rating: dto.rating,
    productId: dto.productId,
    imageUrl: dto.imageUrl,
    isPublished: dto.isPublished,
    isDemo: dto.isDemo,
    sortOrder: dto.sortOrder,
  };
}

async function assertProductExists(
  tx: Prisma.TransactionClient,
  productId: string | null | undefined,
): Promise<void> {
  if (!productId) return;
  const found = await tx.product.findUnique({
    where: { id: productId },
    select: { id: true },
  });
  if (!found) {
    throw new ReviewValidationError("Selected perfume was not found.");
  }
}

/**
 * Public storefront query: published reviews only, display fields only.
 * Explicitly omits isDemo, isPublished, sortOrder, productId, and timestamps.
 */
export async function listPublicReviews(): Promise<PublicReviewDto[]> {
  const rows = await prisma.review.findMany({
    where: { isPublished: true },
    select: PUBLIC_REVIEW_SELECT,
    orderBy: [{ sortOrder: "asc" }, { createdAt: "desc" }],
    take: 60,
  });

  return rows.map((row) => ({
    id: row.id,
    quote: row.quote,
    authorName: row.authorName,
    authorMeta: row.authorMeta,
    rating: row.rating,
    imageUrl: row.imageUrl,
    productName: row.product?.name ?? null,
  }));
}

export async function listAdminReviews(
  query: ListAdminReviewsQuery,
): Promise<AdminReviewListResponse> {
  const where: Prisma.ReviewWhereInput = {};

  if (query.status === "published") {
    where.isPublished = true;
  } else if (query.status === "hidden") {
    where.isPublished = false;
  }

  if (query.demo === "demo") {
    where.isDemo = true;
  } else if (query.demo === "real") {
    where.isDemo = false;
  }

  if (query.q) {
    where.OR = [
      { quote: { contains: query.q, mode: "insensitive" } },
      { authorName: { contains: query.q, mode: "insensitive" } },
      { authorMeta: { contains: query.q, mode: "insensitive" } },
    ];
  }

  const skip = (query.page - 1) * query.pageSize;

  const [total, records, totalCount, publishedCount, demoCount, products] =
    await Promise.all([
      prisma.review.count({ where }),
      prisma.review.findMany({
        where,
        include: ADMIN_REVIEW_INCLUDE,
        orderBy: [{ sortOrder: "asc" }, { createdAt: "desc" }],
        skip,
        take: query.pageSize,
      }),
      prisma.review.count(),
      prisma.review.count({ where: { isPublished: true } }),
      prisma.review.count({ where: { isDemo: true } }),
      prisma.product.findMany({
        select: { id: true, name: true },
        orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      }),
    ]);

  return {
    items: records.map(toAdminReviewDto),
    total,
    page: query.page,
    pageSize: query.pageSize,
    totalPages: Math.max(1, Math.ceil(total / query.pageSize)),
    summary: {
      totalCount,
      publishedCount,
      demoCount,
    },
    products,
  };
}

export async function createAdminReview(
  input: CreateAdminReviewInput,
  actorUserId: string,
): Promise<AdminReviewDto> {
  return prisma.$transaction(async (tx) => {
    await assertProductExists(tx, input.productId);

    // Admin-created reviews are ALWAYS real reviews (isDemo: false) so bulk demo delete can never remove them.
    const created = await tx.review.create({
      data: {
        quote: input.quote,
        authorName: input.authorName,
        authorMeta: input.authorMeta,
        rating: input.rating,
        productId: input.productId,
        imageUrl: input.imageUrl,
        isPublished: input.isPublished,
        isDemo: false,
        sortOrder: input.sortOrder,
      },
      include: ADMIN_REVIEW_INCLUDE,
    });

    const dto = toAdminReviewDto(created);

    await tx.auditLog.create({
      data: {
        actorUserId,
        entityType: "REVIEW",
        entityId: created.id,
        action: "CREATE",
        afterData: toAuditSnapshot(dto),
      },
    });

    return dto;
  });
}

export async function updateAdminReview(
  id: string,
  input: UpdateAdminReviewInput,
  actorUserId: string,
): Promise<AdminReviewDto | null> {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.review.findUnique({
      where: { id },
      include: ADMIN_REVIEW_INCLUDE,
    });
    if (!existing) {
      return null;
    }

    if (input.productId !== undefined) {
      await assertProductExists(tx, input.productId);
    }

    const beforeDto = toAdminReviewDto(existing);

    // Never update isDemo via admin API.
    const updated = await tx.review.update({
      where: { id },
      data: {
        ...(input.quote !== undefined ? { quote: input.quote } : {}),
        ...(input.authorName !== undefined
          ? { authorName: input.authorName }
          : {}),
        ...(input.authorMeta !== undefined
          ? { authorMeta: input.authorMeta }
          : {}),
        ...(input.rating !== undefined ? { rating: input.rating } : {}),
        ...(input.productId !== undefined
          ? { productId: input.productId }
          : {}),
        ...(input.imageUrl !== undefined ? { imageUrl: input.imageUrl } : {}),
        ...(input.isPublished !== undefined
          ? { isPublished: input.isPublished }
          : {}),
        ...(input.sortOrder !== undefined
          ? { sortOrder: input.sortOrder }
          : {}),
      },
      include: ADMIN_REVIEW_INCLUDE,
    });

    const afterDto = toAdminReviewDto(updated);

    const onlyStatusChanged =
      input.isPublished !== undefined &&
      Object.entries(input).every(
        ([key, val]) => key === "isPublished" || val === undefined,
      );

    const action = onlyStatusChanged
      ? input.isPublished
        ? "PUBLISH"
        : "UNPUBLISH"
      : "UPDATE";

    await tx.auditLog.create({
      data: {
        actorUserId,
        entityType: "REVIEW",
        entityId: updated.id,
        action,
        beforeData: toAuditSnapshot(beforeDto),
        afterData: toAuditSnapshot(afterDto),
      },
    });

    return afterDto;
  });
}

export async function deleteAdminReview(
  id: string,
  actorUserId: string,
): Promise<AdminReviewDto | null> {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.review.findUnique({
      where: { id },
      include: ADMIN_REVIEW_INCLUDE,
    });
    if (!existing) {
      return null;
    }

    const beforeDto = toAdminReviewDto(existing);

    await tx.review.delete({
      where: { id },
    });

    await tx.auditLog.create({
      data: {
        actorUserId,
        entityType: "REVIEW",
        entityId: existing.id,
        action: "DELETE",
        beforeData: toAuditSnapshot(beforeDto),
      },
    });

    return beforeDto;
  });
}

export async function deleteAllDemoReviews(
  actorUserId: string,
): Promise<{ deletedCount: number }> {
  return prisma.$transaction(async (tx) => {
    const demoReviews = await tx.review.findMany({
      where: { isDemo: true },
      select: { id: true, authorName: true },
    });

    if (demoReviews.length === 0) {
      return { deletedCount: 0 };
    }

    const result = await tx.review.deleteMany({
      where: { isDemo: true },
    });

    await tx.auditLog.create({
      data: {
        actorUserId,
        entityType: "REVIEW",
        entityId: "demo-batch",
        action: "DELETE_DEMO_BATCH",
        beforeData: {
          deletedCount: result.count,
          deletedIds: demoReviews.map((row) => row.id),
        },
      },
    });

    return { deletedCount: result.count };
  });
}
