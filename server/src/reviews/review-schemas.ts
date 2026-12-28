import { z } from "zod";
import { env } from "../config/env.js";

const VALID_CLOUD_NAME_RE = /^[a-zA-Z0-9_-]+$/;
const SAFE_LOCAL_IMAGE_RE = /^\/images\/[a-zA-Z0-9._/-]+$/;

function resolveConfiguredCloudName(): string | null {
  if (
    env.CLOUDINARY_CLOUD_NAME &&
    VALID_CLOUD_NAME_RE.test(env.CLOUDINARY_CLOUD_NAME)
  ) {
    return env.CLOUDINARY_CLOUD_NAME;
  }
  if (env.CLOUDINARY_URL) {
    try {
      const parsed = new URL(env.CLOUDINARY_URL);
      if (parsed.hostname && VALID_CLOUD_NAME_RE.test(parsed.hostname)) {
        return parsed.hostname;
      }
    } catch {
      return null;
    }
  }
  return null;
}

export function isAllowedReviewImageUrl(raw: string): boolean {
  const value = raw.trim();
  if (value.length === 0 || value.length > 500) {
    return false;
  }

  // Local image under /images/... — strictly reject traversal (".."), double slashes ("//"),
  // backslashes, query/hash suffixes, or trailing slashes.
  if (value.startsWith("/")) {
    if (
      !SAFE_LOCAL_IMAGE_RE.test(value) ||
      value.includes("..") ||
      value.includes("//") ||
      value.endsWith("/")
    ) {
      return false;
    }
    return true;
  }

  // Remote image: verified Cloudinary HTTPS URL only (scoped to configured cloud name when set).
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== "https:") return false;
    if (parsed.hostname !== "res.cloudinary.com") return false;
    if (parsed.pathname.includes("..") || parsed.pathname.includes("//")) {
      return false;
    }
    const cloudName = resolveConfiguredCloudName();
    if (cloudName && !parsed.pathname.startsWith(`/${cloudName}/`)) {
      return false;
    }
    return parsed.pathname.length > 1;
  } catch {
    return false;
  }
}

const optionalTrimmedText = (maxLen: number) =>
  z
    .string()
    .trim()
    .max(maxLen)
    .nullable()
    .optional()
    .transform((value) => {
      if (value === undefined || value === null || value.length === 0) {
        return null;
      }
      return value;
    });

const optionalReviewImageUrlSchema = z
  .string()
  .trim()
  .max(500)
  .nullable()
  .optional()
  .transform((value) => {
    if (value === undefined || value === null || value.length === 0) {
      return null;
    }
    return value;
  })
  .refine(
    (value) => value === null || isAllowedReviewImageUrl(value),
    "Image URL must be a safe local /images/... path or a verified Cloudinary HTTPS URL",
  );

const optionalRatingSchema = z
  .number()
  .int("Rating must be a whole number between 1 and 5")
  .min(1, "Rating must be at least 1")
  .max(5, "Rating must be at most 5")
  .nullable()
  .optional()
  .transform((value) => (value === undefined ? null : value));

const optionalProductIdSchema = z
  .string()
  .trim()
  .max(64)
  .nullable()
  .optional()
  .transform((value) => {
    if (value === undefined || value === null || value.length === 0) {
      return null;
    }
    return value;
  });

/**
 * Intentionally excludes isDemo (and uses .strict()) so admin API requests
 * can never create or convert reviews into demo records.
 */
export const createAdminReviewSchema = z
  .object({
    quote: z
      .string()
      .trim()
      .min(5, "Review quote must be at least 5 characters")
      .max(600, "Review quote must be 600 characters or fewer"),
    authorName: z
      .string()
      .trim()
      .min(1, "Customer name is required")
      .max(80, "Customer name must be 80 characters or fewer"),
    authorMeta: optionalTrimmedText(80),
    rating: optionalRatingSchema,
    productId: optionalProductIdSchema,
    imageUrl: optionalReviewImageUrlSchema,
    isPublished: z.boolean().default(true),
    sortOrder: z
      .number()
      .int("Sort order must be a whole number")
      .min(0)
      .max(10_000)
      .default(0),
  })
  .strict();

/**
 * Partial update schema for PATCH /api/admin/reviews/:id.
 * Intentionally excludes isDemo (and uses .strict()) so isDemo can never be modified.
 */
export const updateAdminReviewSchema = z
  .object({
    quote: z
      .string()
      .trim()
      .min(5, "Review quote must be at least 5 characters")
      .max(600, "Review quote must be 600 characters or fewer")
      .optional(),
    authorName: z
      .string()
      .trim()
      .min(1, "Customer name is required")
      .max(80, "Customer name must be 80 characters or fewer")
      .optional(),
    authorMeta: z
      .string()
      .trim()
      .max(80)
      .nullable()
      .optional()
      .transform((value) => {
        if (value === undefined) return undefined;
        if (value === null || value.length === 0) return null;
        return value;
      }),
    rating: z
      .number()
      .int("Rating must be a whole number between 1 and 5")
      .min(1)
      .max(5)
      .nullable()
      .optional(),
    productId: z
      .string()
      .trim()
      .max(64)
      .nullable()
      .optional()
      .transform((value) => {
        if (value === undefined) return undefined;
        if (value === null || value.length === 0) return null;
        return value;
      }),
    imageUrl: z
      .string()
      .trim()
      .max(500)
      .nullable()
      .optional()
      .transform((value) => {
        if (value === undefined) return undefined;
        if (value === null || value.length === 0) return null;
        return value;
      })
      .refine(
        (value) =>
          value === undefined ||
          value === null ||
          isAllowedReviewImageUrl(value),
        "Image URL must be a safe local /images/... path or a verified Cloudinary HTTPS URL",
      ),
    isPublished: z.boolean().optional(),
    sortOrder: z.number().int().min(0).max(10_000).optional(),
  })
  .strict()
  .refine(
    (data) => Object.values(data).some((value) => value !== undefined),
    "Provide at least one field to update",
  );

export const listAdminReviewsQuerySchema = z.object({
  q: z
    .string()
    .trim()
    .max(100)
    .optional()
    .transform((value) => (value && value.length > 0 ? value : undefined)),
  status: z.enum(["all", "published", "hidden"]).default("all"),
  demo: z.enum(["all", "demo", "real"]).default("all"),
  page: z.coerce.number().int().min(1).max(1000).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});

export type CreateAdminReviewInput = z.infer<typeof createAdminReviewSchema>;
export type UpdateAdminReviewInput = z.infer<typeof updateAdminReviewSchema>;
export type ListAdminReviewsQuery = z.infer<typeof listAdminReviewsQuerySchema>;
