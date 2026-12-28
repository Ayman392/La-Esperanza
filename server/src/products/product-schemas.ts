import { z } from "zod";
import { env } from "../config/env.js";
import type { PerfumeGender, VariantSize } from "../generated/prisma/client.js";

export const VARIANT_SIZE_ORDER = [
  "BOTTLE_15ML",
  "BOTTLE_30ML",
  "TESTER_1_5ML",
] as const satisfies readonly VariantSize[];

export const DEFAULT_VARIANT_PRICES_BDT: Record<VariantSize, number> = {
  BOTTLE_15ML: 399,
  BOTTLE_30ML: 749,
  TESTER_1_5ML: 69,
};

export const VARIANT_SIZE_LABELS: Record<VariantSize, string> = {
  BOTTLE_15ML: "15 ml",
  BOTTLE_30ML: "30 ml",
  TESTER_1_5ML: "1.5 ml Tester",
};

export const PERFUME_GENDERS = [
  "MEN",
  "WOMEN",
  "UNISEX",
] as const satisfies readonly PerfumeGender[];

export const SEASON_PRESETS = [
  "All year",
  "Spring",
  "Summer",
  "Autumn",
  "Winter",
] as const;

export const OCCASION_PRESETS = [
  "Daily",
  "University",
  "Office",
  "Brunch",
  "Date",
  "Night out",
  "Party",
  "Wedding",
  "Formal",
] as const;

export const MAX_PRODUCT_PHOTOS = 6;
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;

/**
 * Reusable Prisma select projection for future public storefront queries.
 * Explicitly omits costBdt so internal product cost can never leak in any public API.
 */
export const PUBLIC_PRODUCT_VARIANT_SELECT = {
  id: true,
  sku: true,
  sizeType: true,
  sizeLabel: true,
  priceBdt: true,
  isActive: true,
} as const;

const VALID_CLOUD_NAME_RE = /^[a-zA-Z0-9_-]+$/;

function resolveConfiguredCloudName(): string | null {
  if (env.CLOUDINARY_CLOUD_NAME && VALID_CLOUD_NAME_RE.test(env.CLOUDINARY_CLOUD_NAME)) {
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

function dedupeStringsCaseInsensitive(items: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of items) {
    const key = item.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(item);
    }
  }
  return result;
}

const optionalTrimmedText = (maxLen: number) =>
  z
    .string()
    .trim()
    .max(maxLen)
    .nullable()
    .optional()
    .transform((val) => {
      if (val === undefined || val === null || val.length === 0) {
        return null;
      }
      return val;
    });

const noteListSchema = z
  .array(z.string().trim().min(1, "Note cannot be empty").max(60))
  .max(20, "At most 20 notes per section")
  .transform(dedupeStringsCaseInsensitive);

const cloudinaryImageUrlSchema = z
  .url("Photo URL must be a valid URL")
  .max(500)
  .refine((value) => {
    try {
      const parsed = new URL(value);
      if (parsed.protocol !== "https:") return false;
      if (parsed.hostname !== "res.cloudinary.com") return false;
      const cloudName = resolveConfiguredCloudName();
      if (cloudName && !parsed.pathname.startsWith(`/${cloudName}/`)) {
        return false;
      }
      return true;
    } catch {
      return false;
    }
  }, "Photo URL must be a verified Cloudinary HTTPS image URL");

export const variantInputSchema = z
  .object({
    sizeType: z.enum(VARIANT_SIZE_ORDER),
    priceBdt: z
      .number()
      .int("Price must be a whole taka amount")
      .min(0, "Price cannot be negative")
      .max(1_000_000, "Price is too large"),
    costBdt: z
      .number()
      .int("Cost must be a whole taka amount")
      .min(0, "Cost cannot be negative")
      .max(1_000_000, "Cost is too large")
      .nullable()
      .optional()
      .transform((val) => (val === undefined ? null : val)),
    isActive: z.boolean(),
  })
  .strict();

export const productPayloadSchema = z
  .object({
    name: z.string().trim().min(1, "Perfume name is required").max(120),
    inspiredBy: z
      .string()
      .trim()
      .min(1, "Inspired-by reference is required")
      .max(160),
    gender: z.enum(PERFUME_GENDERS),
    concentration: z
      .string()
      .trim()
      .min(1, "Concentration is required")
      .max(40)
      .default("EDP"),
    description: optionalTrimmedText(2000),
    topNotes: noteListSchema.default([]),
    heartNotes: noteListSchema.default([]),
    baseNotes: noteListSchema.default([]),
    longevity: optionalTrimmedText(80),
    projection: optionalTrimmedText(80),
    seasons: z
      .array(z.enum(SEASON_PRESETS))
      .max(SEASON_PRESETS.length)
      .default([])
      .transform((items) => Array.from(new Set(items))),
    occasions: z
      .array(z.enum(OCCASION_PRESETS))
      .max(OCCASION_PRESETS.length)
      .default([])
      .transform((items) => Array.from(new Set(items))),
    imageUrls: z
      .array(cloudinaryImageUrlSchema)
      .max(MAX_PRODUCT_PHOTOS, `At most ${MAX_PRODUCT_PHOTOS} photos per product`)
      .default([])
      .transform((items) => Array.from(new Set(items))),
    isActive: z.boolean().optional(),
    sortOrder: z.number().int().min(0).max(10_000).optional(),
    variants: z
      .array(variantInputSchema)
      .length(
        VARIANT_SIZE_ORDER.length,
        "All three sizes (15 ml, 30 ml, and 1.5 ml Tester) are required",
      )
      .superRefine((variants, ctx) => {
        const seen = new Set<VariantSize>();
        for (const variant of variants) {
          if (seen.has(variant.sizeType)) {
            ctx.addIssue({
              code: "custom",
              message: `Duplicate variant size: ${variant.sizeType}`,
            });
          }
          seen.add(variant.sizeType);
        }
        for (const requiredSize of VARIANT_SIZE_ORDER) {
          if (!seen.has(requiredSize)) {
            ctx.addIssue({
              code: "custom",
              message: `Missing required size: ${requiredSize}`,
            });
          }
        }
      }),
  })
  .strict();

export const productStatusSchema = z
  .object({
    isActive: z.boolean(),
  })
  .strict();

export const listProductsQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  gender: z.enum(["ALL", ...PERFUME_GENDERS]).default("ALL"),
  status: z.enum(["all", "active", "inactive"]).default("all"),
  page: z.coerce.number().int().min(1).max(1000).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});

export type ProductPayloadInput = z.infer<typeof productPayloadSchema>;
export type VariantPayloadInput = z.infer<typeof variantInputSchema>;
export type ListProductsQuery = z.infer<typeof listProductsQuerySchema>;
