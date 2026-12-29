import { z } from "zod";

export const EXPENSE_CATEGORY_VALUES = [
  "COURIER_CHARGE",
  "MATERIALS",
  "PACKAGING",
  "MARKETING",
  "OPERATIONS",
  "OTHER",
] as const;

export const EXPENSE_PAYER_TYPE_VALUES = [
  "PARTNER_PERSONAL",
  "BUSINESS_CASH",
] as const;

export const EXPENSE_LIST_SORT_VALUES = [
  "DATE_DESC",
  "DATE_ASC",
  "AMOUNT_DESC",
  "AMOUNT_ASC",
  "CREATED_DESC",
] as const;

export type ExpenseCategoryValue = (typeof EXPENSE_CATEGORY_VALUES)[number];
export type ExpensePayerTypeValue = (typeof EXPENSE_PAYER_TYPE_VALUES)[number];
export type ExpenseListSort = (typeof EXPENSE_LIST_SORT_VALUES)[number];

/**
 * Validates a strict real calendar YYYY-MM-DD date string (rejects impossible dates like 2026-02-31).
 */
export function isValidCalendarYmd(raw: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return false;
  const parts = raw.split("-");
  const year = Number(parts[0]);
  const month = Number(parts[1]);
  const day = Number(parts[2]);
  if (
    !Number.isInteger(year) ||
    !Number.isInteger(month) ||
    !Number.isInteger(day) ||
    year < 2000 ||
    year > 2100 ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31
  ) {
    return false;
  }
  const check = new Date(Date.UTC(year, month - 1, day));
  return (
    check.getUTCFullYear() === year &&
    check.getUTCMonth() === month - 1 &&
    check.getUTCDate() === day
  );
}

export const dhakaDateSchema = z
  .string()
  .trim()
  .refine(isValidCalendarYmd, {
    message: "Enter a valid calendar date in YYYY-MM-DD format.",
  });

const optionalDhakaDateQuerySchema = z.preprocess(
  (value) =>
    typeof value === "string" && value.trim().length === 0 ? undefined : value,
  dhakaDateSchema.optional(),
);

const optionalSearchQuerySchema = z.preprocess(
  (value) =>
    typeof value === "string" && value.trim().length === 0 ? undefined : value,
  z.string().trim().max(80).optional(),
);

const optionalPartnerFilterSchema = z.preprocess(
  (value) =>
    typeof value === "string" &&
    (value.trim().length === 0 || value.trim().toUpperCase() === "ALL")
      ? "ALL"
      : value,
  z.string().trim().min(1).max(64).default("ALL"),
);

export const adminListExpensesQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).max(1000).default(1),
    pageSize: z.coerce.number().int().min(1).max(50).default(20),
    q: optionalSearchQuerySchema,
    category: z.enum(["ALL", ...EXPENSE_CATEGORY_VALUES]).default("ALL"),
    paidByType: z.enum(["ALL", ...EXPENSE_PAYER_TYPE_VALUES]).default("ALL"),
    paidByUserId: optionalPartnerFilterSchema,
    from: optionalDhakaDateQuerySchema,
    to: optionalDhakaDateQuerySchema,
    sort: z.enum(EXPENSE_LIST_SORT_VALUES).default("DATE_DESC"),
  })
  .superRefine((data, ctx) => {
    if (data.from && data.to && data.from > data.to) {
      ctx.addIssue({
        code: "custom",
        path: ["from"],
        message: "Start date cannot be after end date.",
      });
    }
  });

const nullableTrimmedNoteSchema = z
  .union([z.string().trim().max(500, "Note must be at most 500 characters."), z.null()])
  .transform((value) => (value === null || value.length === 0 ? null : value));

const nullableOrderNumberSchema = z
  .union([
    z
      .string()
      .trim()
      .max(40, "Order number must be at most 40 characters.")
      .transform((value) => (value.length === 0 ? null : value.toUpperCase())),
    z.null(),
  ]);

export const adminCreateExpenseSchema = z
  .object({
    expenseDate: dhakaDateSchema,
    category: z.enum(EXPENSE_CATEGORY_VALUES),
    amountBdt: z
      .number()
      .int("Amount must be a whole taka integer.")
      .min(1, "Amount must be at least ৳1.")
      .max(10_000_000, "Amount exceeds the maximum allowed limit."),
    paidByType: z.enum(EXPENSE_PAYER_TYPE_VALUES),
    paidByUserId: z.string().trim().min(1, "Select who paid for this expense.").max(64),
    orderNumber: nullableOrderNumberSchema.optional().default(null),
    note: nullableTrimmedNoteSchema.optional().default(null),
  })
  .strict();

export const adminUpdateExpenseSchema = z
  .object({
    expenseDate: dhakaDateSchema.optional(),
    category: z.enum(EXPENSE_CATEGORY_VALUES).optional(),
    amountBdt: z
      .number()
      .int("Amount must be a whole taka integer.")
      .min(1, "Amount must be at least ৳1.")
      .max(10_000_000, "Amount exceeds the maximum allowed limit.")
      .optional(),
    paidByType: z.enum(EXPENSE_PAYER_TYPE_VALUES).optional(),
    paidByUserId: z
      .string()
      .trim()
      .min(1, "Select who paid for this expense.")
      .max(64)
      .optional(),
    orderNumber: nullableOrderNumberSchema.optional(),
    note: nullableTrimmedNoteSchema.optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    const hasAtLeastOneField =
      data.expenseDate !== undefined ||
      data.category !== undefined ||
      data.amountBdt !== undefined ||
      data.paidByType !== undefined ||
      data.paidByUserId !== undefined ||
      data.orderNumber !== undefined ||
      data.note !== undefined;

    if (!hasAtLeastOneField) {
      ctx.addIssue({
        code: "custom",
        message: "Provide at least one expense field to update.",
      });
    }
  });

export const adminDeleteExpenseSchema = z
  .object({
    reason: z
      .string()
      .trim()
      .min(3, "Please provide a short reason (at least 3 characters).")
      .max(300, "Reason must be at most 300 characters."),
  })
  .strict();

export type AdminListExpensesQuery = z.infer<
  typeof adminListExpensesQuerySchema
>;
export type AdminCreateExpenseInput = z.infer<typeof adminCreateExpenseSchema>;
export type AdminUpdateExpenseInput = z.infer<typeof adminUpdateExpenseSchema>;
export type AdminDeleteExpenseInput = z.infer<typeof adminDeleteExpenseSchema>;

/**
 * Escapes PostgreSQL ILIKE wildcards (\, %, _) so user search input is matched literally.
 */
export function escapeIlikePattern(raw: string): string {
  return raw.replace(/\\/g, "\\\\").replace(/%/g, "\\%").replace(/_/g, "\\_");
}
