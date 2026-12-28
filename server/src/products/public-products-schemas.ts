import { z } from "zod";
import { PERFUME_GENDERS } from "./product-schemas.js";

const genderFilterSchema = z.preprocess((value) => {
  if (typeof value === "string") {
    const upper = value.trim().toUpperCase();
    return upper.length === 0 ? "ALL" : upper;
  }
  return value;
}, z.enum(["ALL", ...PERFUME_GENDERS]).default("ALL"));

export const publicListProductsQuerySchema = z.object({
  q: z
    .string()
    .trim()
    .max(100)
    .optional()
    .transform((value) => (value && value.length > 0 ? value : undefined)),
  gender: genderFilterSchema,
  page: z.coerce.number().int().min(1).max(1000).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});

export const publicProductSlugSchema = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/i, "Invalid product slug");

export type PublicListProductsQuery = z.infer<
  typeof publicListProductsQuerySchema
>;
