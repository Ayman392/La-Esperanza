import { z } from "zod";
import { VARIANT_SIZE_ORDER } from "../products/product-schemas.js";

const CALENDAR_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const BATCH_NUMBER_RE = /^[A-Z0-9][A-Z0-9._-]{0,59}$/;

export const STOCK_MOVEMENT_TYPES = [
  "BATCH_FILL",
  "ORDER_RESERVE",
  "ORDER_RELEASE",
  "ORDER_DISPATCH",
  "QUICK_SALE",
  "RETURN_RESTOCK",
  "RETURN_WRITEOFF",
  "DAMAGED_WRITEOFF",
  "ADJUSTMENT",
] as const;

export function getTodayDhakaDateString(now: Date = new Date()): string {
  // en-CA formats deterministically as YYYY-MM-DD
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Dhaka",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export function isValidCalendarDate(dateStr: string): boolean {
  if (!CALENDAR_DATE_RE.test(dateStr)) return false;
  const parts = dateStr.split("-");
  const year = Number(parts[0]);
  const month = Number(parts[1]);
  const day = Number(parts[2]);
  if (year < 2020 || year > 2100) return false;
  const check = new Date(Date.UTC(year, month - 1, day));
  return (
    check.getUTCFullYear() === year &&
    check.getUTCMonth() === month - 1 &&
    check.getUTCDate() === day
  );
}

export function dhakaDateToUtcDate(dateStr: string): Date {
  // Store Dhaka midnight (+06:00) so displaying in Asia/Dhaka always matches dateStr
  return new Date(`${dateStr}T00:00:00+06:00`);
}

const booleanQueryFlag = z
  .union([z.boolean(), z.string()])
  .optional()
  .transform((val) => val === true || val === "true");

export const fillBatchSchema = z
  .object({
    variantId: z.string().trim().min(1, "Select a perfume size").max(64),
    batchNumber: z
      .string()
      .trim()
      .min(1, "Batch number is required")
      .max(60, "Batch number is too long")
      .transform((val) => val.toUpperCase())
      .refine(
        (val) => BATCH_NUMBER_RE.test(val),
        "Batch number may contain only letters, numbers, hyphens, underscores, and dots",
      ),
    quantity: z
      .number()
      .int("Quantity must be a whole number")
      .min(1, "Quantity must be at least 1")
      .max(100_000, "Quantity is too large"),
    filledAt: z
      .string()
      .trim()
      .refine(isValidCalendarDate, "Enter a valid fill date (YYYY-MM-DD)"),
    notes: z
      .string()
      .trim()
      .max(300, "Notes must be 300 characters or fewer")
      .nullable()
      .optional()
      .transform((val) =>
        val === undefined || val === null || val.length === 0 ? null : val,
      ),
    idempotencyKey: z
      .string()
      .trim()
      .min(8, "Idempotency key is required")
      .max(120),
  })
  .strict();

export const adjustStockSchema = z
  .object({
    batchId: z.string().trim().min(1, "Select a batch").max(64),
    type: z.enum(["ADJUSTMENT", "DAMAGED_WRITEOFF"]),
    quantityDelta: z
      .number()
      .int("Quantity must be a whole number")
      .min(-100_000, "Adjustment is too large")
      .max(100_000, "Adjustment is too large")
      .refine((n) => n !== 0, "Quantity change cannot be 0"),
    reason: z
      .string()
      .trim()
      .min(3, "Reason is required (at least 3 characters)")
      .max(300, "Reason must be 300 characters or fewer"),
    idempotencyKey: z
      .string()
      .trim()
      .min(8, "Idempotency key is required")
      .max(120),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.type === "DAMAGED_WRITEOFF" && data.quantityDelta >= 0) {
      ctx.addIssue({
        code: "custom",
        path: ["quantityDelta"],
        message: "Damaged write-off must reduce stock (negative quantity)",
      });
    }
  });

export const updateThresholdSchema = z
  .object({
    lowStockThreshold: z
      .number()
      .int("Low-stock limit must be a whole number")
      .min(0, "Low-stock limit cannot be negative")
      .max(10_000, "Low-stock limit is too large"),
  })
  .strict();

export const stockOverviewQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  sizeType: z.enum(["ALL", ...VARIANT_SIZE_ORDER]).default("ALL"),
  lowStockOnly: booleanQueryFlag,
  includeInactive: booleanQueryFlag,
  page: z.coerce.number().int().min(1).max(1000).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});

export const stockMovementsQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  variantId: z.string().trim().max(64).optional(),
  batchId: z.string().trim().max(64).optional(),
  type: z.enum(["ALL", ...STOCK_MOVEMENT_TYPES]).default("ALL"),
  page: z.coerce.number().int().min(1).max(1000).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});

export const suggestBatchNumberQuerySchema = z.object({
  variantId: z.string().trim().min(1).max(64),
  date: z
    .string()
    .trim()
    .optional()
    .refine(
      (val) => val === undefined || val === "" || isValidCalendarDate(val),
      "Date must be YYYY-MM-DD",
    )
    .transform((val) =>
      val && val.length > 0 ? val : getTodayDhakaDateString(),
    ),
});

export type FillBatchInput = z.infer<typeof fillBatchSchema>;
export type AdjustStockInput = z.infer<typeof adjustStockSchema>;
export type UpdateThresholdInput = z.infer<typeof updateThresholdSchema>;
export type StockOverviewQuery = z.infer<typeof stockOverviewQuerySchema>;
export type StockMovementsQuery = z.infer<typeof stockMovementsQuerySchema>;
export type SuggestBatchNumberQuery = z.infer<
  typeof suggestBatchNumberQuerySchema
>;
