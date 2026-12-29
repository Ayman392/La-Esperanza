import { z } from "zod";
import { bdPhoneSchema } from "../orders/order-schemas.js";

export const CUSTOMER_LIST_FILTER_VALUES = [
  "ALL",
  "HAS_DUE",
  "REPEAT",
] as const;

export const CUSTOMER_LIST_AREA_VALUES = [
  "ALL",
  "INSIDE_DHAKA",
  "OUTSIDE_DHAKA",
  "IN_PERSON",
] as const;

export const CUSTOMER_LIST_SORT_VALUES = [
  "LAST_ORDER_DESC",
  "TOTAL_SPENT_DESC",
  "DUE_DESC",
  "ORDERS_DESC",
  "CREATED_DESC",
] as const;

export type CustomerListFilter = (typeof CUSTOMER_LIST_FILTER_VALUES)[number];
export type CustomerListAreaFilter = (typeof CUSTOMER_LIST_AREA_VALUES)[number];
export type CustomerListSort = (typeof CUSTOMER_LIST_SORT_VALUES)[number];

const optionalSearchQuerySchema = z.preprocess(
  (value) =>
    typeof value === "string" && value.trim().length === 0 ? undefined : value,
  z.string().trim().max(80).optional(),
);

export const adminListCustomersQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(1000).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
  q: optionalSearchQuerySchema,
  filter: z.enum(CUSTOMER_LIST_FILTER_VALUES).default("ALL"),
  area: z.enum(CUSTOMER_LIST_AREA_VALUES).default("ALL"),
  sort: z.enum(CUSTOMER_LIST_SORT_VALUES).default("LAST_ORDER_DESC"),
});

const nullableTrimmedText = (max: number) =>
  z
    .union([z.string().trim().max(max), z.null()])
    .transform((value) => (value === null || value.length === 0 ? null : value));

export const adminUpdateCustomerSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, "Customer name must be at least 2 characters.")
      .max(120, "Customer name must be at most 120 characters.")
      .optional(),
    phone: bdPhoneSchema.optional(),
    defaultAddress: nullableTrimmedText(300).optional(),
    defaultArea: z
      .enum(["INSIDE_DHAKA", "OUTSIDE_DHAKA", "IN_PERSON"])
      .nullable()
      .optional(),
    notes: nullableTrimmedText(1000).optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    const hasAtLeastOneField =
      data.name !== undefined ||
      data.phone !== undefined ||
      data.defaultAddress !== undefined ||
      data.defaultArea !== undefined ||
      data.notes !== undefined;

    if (!hasAtLeastOneField) {
      ctx.addIssue({
        code: "custom",
        message: "Provide at least one customer field to update.",
      });
    }
  });

export type AdminListCustomersQuery = z.infer<
  typeof adminListCustomersQuerySchema
>;
export type AdminUpdateCustomerInput = z.infer<
  typeof adminUpdateCustomerSchema
>;

/**
 * Escapes PostgreSQL ILIKE wildcards (\, %, _) so user search input is matched literally.
 */
export function escapeIlikePattern(raw: string): string {
  return raw.replace(/\\/g, "\\\\").replace(/%/g, "\\%").replace(/_/g, "\\_");
}
