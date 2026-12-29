import { z } from "zod";
import { bdPhoneSchema } from "../orders/order-schemas.js";

export const WALLET_ACCOUNT_TYPE_VALUES = [
  "PERSONAL",
  "MERCHANT",
  "AGENT",
] as const;

export type WalletAccountTypeValue =
  (typeof WALLET_ACCOUNT_TYPE_VALUES)[number];

const nullableBdWalletNumberSchema = z.preprocess(
  (value) => {
    if (value === null) return null;
    if (typeof value === "string" && value.trim().length === 0) return null;
    return value;
  },
  z.union([z.null(), bdPhoneSchema]),
);

const wholeTakaFeeSchema = (label: string) =>
  z
    .number()
    .int(`${label} must be a whole taka integer.`)
    .min(0, `${label} cannot be negative.`)
    .max(100_000, `${label} exceeds the allowed limit.`);

export const adminUpdateStoreSettingsSchema = z
  .object({
    deliveryInsideDhakaBdt: wholeTakaFeeSchema("Inside Dhaka delivery charge").optional(),
    deliveryOutsideDhakaBdt: wholeTakaFeeSchema("Outside Dhaka delivery charge").optional(),
    requireAdvanceOutsideDhaka: z.boolean().optional(),
    bkashNumber: nullableBdWalletNumberSchema.optional(),
    bkashAccountType: z.enum(WALLET_ACCOUNT_TYPE_VALUES).optional(),
    nagadNumber: nullableBdWalletNumberSchema.optional(),
    nagadAccountType: z.enum(WALLET_ACCOUNT_TYPE_VALUES).optional(),
    bundle3x15mlPriceBdt: wholeTakaFeeSchema("3×15 ml bundle price").optional(),
    bundle3x30mlPriceBdt: wholeTakaFeeSchema("3×30 ml bundle price").optional(),
    minStandaloneTesters: z
      .number()
      .int("Minimum standalone testers must be a whole number.")
      .min(1, "Minimum standalone testers must be at least 1.")
      .max(20, "Minimum standalone testers cannot exceed 20.")
      .optional(),
    freeTesterOn3x15mlEnabled: z.boolean().optional(),
    freeTesterEvery15mlCount: z
      .number()
      .int("Free tester bottle threshold must be a whole number.")
      .min(1, "Free tester threshold must be at least 1.")
      .max(20, "Free tester threshold cannot exceed 20.")
      .optional(),
    freeTesterAppliesToBundle: z.boolean().optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    const hasAnyField = Object.values(data).some((v) => v !== undefined);
    if (!hasAnyField) {
      ctx.addIssue({
        code: "custom",
        message: "Provide at least one setting field to update.",
      });
    }
  });

export type AdminUpdateStoreSettingsInput = z.infer<
  typeof adminUpdateStoreSettingsSchema
>;
