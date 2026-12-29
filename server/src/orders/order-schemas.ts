import { z } from "zod";
import {
  tryNormalizeBdPhone,
  tryNormalizeTransactionId,
} from "../lib/normalize.js";
import { normalizeBangladeshDistrict } from "./bd-districts.js";

export const ORDER_STATUS_VALUES = [
  "NEW",
  "CONFIRMED",
  "PACKED",
  "SENT_TO_PATHAO",
  "DELIVERED",
  "CANCELLED",
  "RETURNED",
] as const;

export const ORDER_CHANNEL_VALUES = [
  "WEBSITE",
  "WHATSAPP",
  "MESSENGER",
  "OTHER_SOCIAL",
  "QUICK_SALE",
] as const;

export const DELIVERY_AREA_VALUES = [
  "INSIDE_DHAKA",
  "OUTSIDE_DHAKA",
  "IN_PERSON",
] as const;

export const DERIVED_PAYMENT_STATUS_VALUES = [
  "ALL",
  "UNPAID",
  "PENDING_VERIFICATION",
  "PARTIALLY_PAID",
  "PAID",
  "DUE_FROM_COURIER",
  "DUE_FROM_CUSTOMER",
  "REFUNDED",
] as const;

export const idempotencyKeySchema = z
  .string()
  .min(8, "Idempotency key must be at least 8 characters.")
  .max(128, "Idempotency key must be at most 128 characters.")
  .regex(
    /^[\x21-\x7E]+$/,
    "Idempotency key must contain visible ASCII characters without whitespace.",
  );

export const bdPhoneSchema = z
  .string()
  .trim()
  .min(1, "Phone number is required.")
  .transform((raw, ctx) => {
    const normalized = tryNormalizeBdPhone(raw);
    if (!normalized) {
      ctx.addIssue({
        code: "custom",
        message: "Enter a valid 11-digit Bangladesh mobile number (01XXXXXXXXX).",
      });
      return z.NEVER;
    }
    return normalized;
  });

export const transactionIdSchema = z
  .string()
  .trim()
  .min(1, "Transaction ID is required.")
  .transform((raw, ctx) => {
    const normalized = tryNormalizeTransactionId(raw);
    if (!normalized) {
      ctx.addIssue({
        code: "custom",
        message: "Transaction ID must be 6–20 letters and numbers.",
      });
      return z.NEVER;
    }
    return normalized;
  });

export const districtSchema = z
  .string()
  .trim()
  .min(1, "District is required.")
  .transform((raw, ctx) => {
    const resolved = normalizeBangladeshDistrict(raw);
    if (!resolved) {
      ctx.addIssue({
        code: "custom",
        message: "Select a valid Bangladesh district.",
      });
      return z.NEVER;
    }
    return resolved;
  });

const optionalEmailSchema = z
  .preprocess(
    (value) =>
      typeof value === "string" && value.trim().length === 0 ? undefined : value,
    z.email("Enter a valid email address.").max(120).optional(),
  );

const optionalTrimmedText = (max: number) =>
  z.preprocess(
    (value) =>
      typeof value === "string" && value.trim().length === 0 ? undefined : value,
    z.string().trim().max(max).optional(),
  );

export const orderLineInputSchema = z
  .object({
    variantId: z.string().trim().min(1).max(64),
    quantity: z.number().int().min(1).max(20),
  })
  .strict();

export const orderBundleInputSchema = z
  .object({
    bundleType: z.enum(["PICK_3_15ML", "PICK_3_30ML"]),
    items: z.array(orderLineInputSchema).min(1).max(3),
  })
  .strict()
  .superRefine((bundle, ctx) => {
    const totalQty = bundle.items.reduce((sum, item) => sum + item.quantity, 0);
    if (totalQty !== 3) {
      ctx.addIssue({
        code: "custom",
        path: ["items"],
        message: "Each Pick any 3 bundle must contain exactly 3 bottles.",
      });
    }
  });

/**
 * Matches NormalizedPaymentPayload from client/src/lib/checkout-payment.ts.
 */
export const checkoutPaymentInputSchema = z
  .discriminatedUnion("method", [
    z
      .object({
        method: z.literal("COD"),
        walletProvider: z.enum(["BKASH", "NAGAD"]).nullable().optional().default(null),
        timing: z.enum(["ON_DELIVERY", "ADVANCE_DELIVERY"]).default("ON_DELIVERY"),
        senderNumber: z.string().trim().nullable().optional().default(null),
        transactionId: z.string().trim().nullable().optional().default(null),
      })
      .strict(),
    z
      .object({
        method: z.enum(["BKASH", "NAGAD"]),
        walletProvider: z.enum(["BKASH", "NAGAD"]),
        timing: z.enum(["FULL", "ADVANCE_DELIVERY"]),
        senderNumber: bdPhoneSchema,
        transactionId: transactionIdSchema,
      })
      .strict(),
  ])
  .superRefine((data, ctx) => {
    if (data.method === "COD") {
      if (data.timing === "ADVANCE_DELIVERY") {
        if (!data.walletProvider) {
          ctx.addIssue({
            code: "custom",
            path: ["walletProvider"],
            message: "Wallet provider is required for advance delivery payment.",
          });
        }
        const normalizedPhone = data.senderNumber
          ? tryNormalizeBdPhone(data.senderNumber)
          : null;
        if (!normalizedPhone) {
          ctx.addIssue({
            code: "custom",
            path: ["senderNumber"],
            message: "Valid BD sender number is required for advance payment.",
          });
        }
        const normalizedTx = data.transactionId
          ? tryNormalizeTransactionId(data.transactionId)
          : null;
        if (!normalizedTx) {
          ctx.addIssue({
            code: "custom",
            path: ["transactionId"],
            message: "Valid transaction ID (6–20 alphanumeric chars) is required for advance payment.",
          });
        }
      } else {
        if (data.walletProvider || data.senderNumber || data.transactionId) {
          ctx.addIssue({
            code: "custom",
            path: ["timing"],
            message: "Wallet details should only be sent when making a wallet transfer.",
          });
        }
      }
    } else if (data.walletProvider !== data.method) {
      ctx.addIssue({
        code: "custom",
        path: ["walletProvider"],
        message: "walletProvider must match selected payment method.",
      });
    }
  })
  .transform((data) => {
    if (data.method === "COD") {
      if (data.timing === "ADVANCE_DELIVERY") {
        return {
          method: "COD" as const,
          walletProvider: data.walletProvider as "BKASH" | "NAGAD",
          timing: "ADVANCE_DELIVERY" as const,
          senderNumber: tryNormalizeBdPhone(data.senderNumber ?? "")!,
          transactionId: tryNormalizeTransactionId(data.transactionId ?? "")!,
        };
      }
      return {
        method: "COD" as const,
        walletProvider: null,
        timing: "ON_DELIVERY" as const,
        senderNumber: null,
        transactionId: null,
      };
    }
    return {
      method: data.method,
      walletProvider: data.walletProvider,
      timing: data.timing,
      senderNumber: data.senderNumber,
      transactionId: data.transactionId,
    };
  });

export const publicCreateOrderSchema = z
  .object({
    idempotencyKey: idempotencyKeySchema,
    shipping: z
      .object({
        firstName: z.string().trim().min(2, "Enter your first name.").max(60),
        lastName: z.string().trim().min(2, "Enter your last name.").max(60),
        phone: bdPhoneSchema,
        email: optionalEmailSchema,
        address: z
          .string()
          .trim()
          .min(5, "Enter your house, road, and delivery address.")
          .max(240),
        district: districtSchema,
        thana: z.string().trim().min(2, "Enter your area or thana.").max(80),
        postCode: optionalTrimmedText(10),
      })
      .strict(),
    deliveryArea: z.enum(["INSIDE_DHAKA", "OUTSIDE_DHAKA"]),
    items: z.array(orderLineInputSchema).max(50).optional().default([]),
    bundles: z.array(orderBundleInputSchema).max(10).optional().default([]),
    freeTesters: z.array(orderLineInputSchema).max(20).optional().default([]),
    payment: checkoutPaymentInputSchema,
    customerNote: optionalTrimmedText(300),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.items.length === 0 && data.bundles.length === 0) {
      ctx.addIssue({
        code: "custom",
        path: ["items"],
        message: "Order must include at least one perfume or bundle.",
      });
    }

    if (
      data.deliveryArea === "INSIDE_DHAKA" &&
      data.shipping.district !== "Dhaka"
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["deliveryArea"],
        message:
          "Inside Dhaka delivery is only available when the selected district is Dhaka.",
      });
    }
  });

export const publicTrackOrderQuerySchema = z
  .object({
    orderNumber: z
      .string()
      .trim()
      .min(4, "Order number is required.")
      .max(40)
      .transform((value) => value.toUpperCase()),
    phone: bdPhoneSchema,
  })
  .strict();

export const adminListOrdersQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(1000).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
  status: z.enum(["ALL", ...ORDER_STATUS_VALUES]).default("ALL"),
  paymentStatus: z.enum(DERIVED_PAYMENT_STATUS_VALUES).default("ALL"),
  channel: z.enum(["ALL", ...ORDER_CHANNEL_VALUES]).default("ALL"),
  deliveryArea: z.enum(["ALL", ...DELIVERY_AREA_VALUES]).default("ALL"),
  q: z
    .string()
    .trim()
    .max(100)
    .optional()
    .transform((value) => (value && value.length > 0 ? value : undefined)),
});

export const adminDiscountInputSchema = z
  .object({
    type: z.enum(["FIXED", "PERCENT"]),
    value: z.number().int().min(0).max(1_000_000),
  })
  .strict()
  .superRefine((discount, ctx) => {
    if (discount.type === "PERCENT" && discount.value > 100) {
      ctx.addIssue({
        code: "custom",
        path: ["value"],
        message: "Percentage discount cannot exceed 100%.",
      });
    }
  });

export const quickSaleBatchAllocationSchema = z
  .object({
    variantId: z.string().trim().min(1).max(64),
    batchId: z.string().trim().min(1).max(64),
    quantity: z.number().int().min(1).max(1000),
  })
  .strict();

export const dispatchBatchAllocationSchema = z
  .object({
    orderItemId: z.string().trim().min(1).max(64),
    batchId: z.string().trim().min(1).max(64),
    quantity: z.number().int().min(1).max(1000),
  })
  .strict();

export const adminCreateOrderPaymentSchema = z
  .object({
    mode: z.enum(["PAID", "PENDING_VERIFICATION", "DUE_FROM_CUSTOMER"]),
    method: z.enum(["CASH", "BKASH", "NAGAD"]),
    purpose: z
      .enum(["ADVANCE_DELIVERY", "ORDER_PAYMENT"])
      .optional()
      .default("ORDER_PAYMENT"),
    amountBdt: z.number().int().min(1).max(10_000_000).optional(),
    senderNumber: z
      .preprocess(
        (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
        bdPhoneSchema.optional(),
      ),
    transactionId: z
      .preprocess(
        (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
        transactionIdSchema.optional(),
      ),
    receivedByPartnerId: z.string().cuid().optional(),
    notes: optionalTrimmedText(300),
  })
  .strict()
  .superRefine((payment, ctx) => {
    if (payment.mode === "PAID" && !payment.receivedByPartnerId) {
      ctx.addIssue({
        code: "custom",
        path: ["receivedByPartnerId"],
        message: "Select which partner received this payment.",
      });
    }
    if (payment.mode === "PENDING_VERIFICATION") {
      if (payment.method === "CASH") {
        ctx.addIssue({
          code: "custom",
          path: ["method"],
          message: "Pending verification payments must use bKash or Nagad.",
        });
      }
      if (!payment.transactionId) {
        ctx.addIssue({
          code: "custom",
          path: ["transactionId"],
          message: "Transaction ID is required for pending verification.",
        });
      }
    }
    if (payment.mode === "DUE_FROM_CUSTOMER" && payment.receivedByPartnerId) {
      ctx.addIssue({
        code: "custom",
        path: ["receivedByPartnerId"],
        message: "Due payments cannot have a receiving partner yet.",
      });
    }
  });

export const adminCreateOrderSchema = z
  .object({
    idempotencyKey: idempotencyKeySchema,
    channel: z.enum(["WHATSAPP", "MESSENGER", "OTHER_SOCIAL", "QUICK_SALE"]),
    deliveryArea: z.enum(["INSIDE_DHAKA", "OUTSIDE_DHAKA", "IN_PERSON"]),
    customer: z
      .object({
        name: z.string().trim().min(2).max(100),
        phone: bdPhoneSchema,
        address: optionalTrimmedText(300),
      })
      .strict()
      .optional(),
    items: z.array(orderLineInputSchema).max(50).optional().default([]),
    bundles: z.array(orderBundleInputSchema).max(10).optional().default([]),
    freeTesters: z.array(orderLineInputSchema).max(20).optional().default([]),
    discount: adminDiscountInputSchema.optional(),
    initialStatus: z.enum(["NEW", "CONFIRMED"]).optional().default("NEW"),
    overrideAdvanceCheck: z.boolean().optional().default(false),
    overrideAdvanceReason: optionalTrimmedText(300),
    payment: adminCreateOrderPaymentSchema.optional(),
    batchAllocations: z
      .array(quickSaleBatchAllocationSchema)
      .max(100)
      .optional(),
    customerNote: optionalTrimmedText(300),
    adminNote: optionalTrimmedText(500),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.items.length === 0 && data.bundles.length === 0) {
      ctx.addIssue({
        code: "custom",
        path: ["items"],
        message: "Order must include at least one perfume or bundle.",
      });
    }

    if (data.channel === "QUICK_SALE") {
      if (data.deliveryArea !== "IN_PERSON") {
        ctx.addIssue({
          code: "custom",
          path: ["deliveryArea"],
          message: "Quick sales must use IN_PERSON delivery area.",
        });
      }
      if (!data.payment) {
        ctx.addIssue({
          code: "custom",
          path: ["payment"],
          message: "Quick sales require payment information (paid or due).",
        });
      } else if (
        data.payment.mode === "DUE_FROM_CUSTOMER" &&
        !data.customer
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["customer"],
          message: "Due quick sales require customer name and phone.",
        });
      } else if (data.payment.mode === "PENDING_VERIFICATION") {
        ctx.addIssue({
          code: "custom",
          path: ["payment", "mode"],
          message: "In-person quick sales must be PAID or DUE_FROM_CUSTOMER.",
        });
      }
    } else {
      if (data.deliveryArea === "IN_PERSON") {
        ctx.addIssue({
          code: "custom",
          path: ["deliveryArea"],
          message: "Delivery orders must use INSIDE_DHAKA or OUTSIDE_DHAKA.",
        });
      }
      if (!data.customer) {
        ctx.addIssue({
          code: "custom",
          path: ["customer"],
          message: "Delivery orders require customer name, phone, and address.",
        });
      } else if (!data.customer.address || data.customer.address.length < 5) {
        ctx.addIssue({
          code: "custom",
          path: ["customer", "address"],
          message: "Delivery orders require a full shipping address.",
        });
      }
      if (
        data.overrideAdvanceCheck &&
        (!data.overrideAdvanceReason || data.overrideAdvanceReason.length < 3)
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["overrideAdvanceReason"],
          message: "Provide a reason when overriding the advance payment check.",
        });
      }
    }
  });

export const adminUpdateOrderStatusSchema = z
  .object({
    status: z.enum([
      "CONFIRMED",
      "PACKED",
      "SENT_TO_PATHAO",
      "DELIVERED",
      "CANCELLED",
      "RETURNED",
    ]),
    courierName: optionalTrimmedText(80),
    trackingNumber: optionalTrimmedText(100),
    batchAllocations: z
      .array(dispatchBatchAllocationSchema)
      .max(100)
      .optional(),
    overrideAdvanceCheck: z.boolean().optional().default(false),
    reason: optionalTrimmedText(300),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (
      (data.status === "CANCELLED" || data.status === "RETURNED") &&
      (!data.reason || data.reason.length < 3)
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["reason"],
        message: "Provide a short reason for cancelling or returning an order.",
      });
    }
    if (data.overrideAdvanceCheck && (!data.reason || data.reason.length < 3)) {
      ctx.addIssue({
        code: "custom",
        path: ["reason"],
        message: "Provide a reason when overriding the advance payment check.",
      });
    }
  });

export const adminReturnInspectSchema = z
  .object({
    inspections: z
      .array(
        z
          .object({
            orderItemBatchId: z.string().cuid(),
            disposition: z.enum(["RESELLABLE", "DAMAGED"]),
            quantity: z.number().int().min(1).max(1000),
            reason: optionalTrimmedText(300),
          })
          .strict()
          .superRefine((entry, ctx) => {
            if (
              entry.disposition === "DAMAGED" &&
              (!entry.reason || entry.reason.length < 3)
            ) {
              ctx.addIssue({
                code: "custom",
                path: ["reason"],
                message: "Provide a reason when writing off damaged returned stock.",
              });
            }
          }),
      )
      .min(1)
      .max(100),
  })
  .strict();

export const adminRecordPaymentSchema = z
  .object({
    method: z.enum(["CASH", "COD", "BKASH", "NAGAD"]),
    purpose: z
      .enum([
        "ADVANCE_DELIVERY",
        "ORDER_PAYMENT",
        "COD_COLLECTION",
        "DUE_SETTLEMENT",
        "REFUND",
      ])
      .default("ORDER_PAYMENT"),
    status: z.enum([
      "VERIFIED",
      "PENDING_VERIFICATION",
      "DUE_FROM_COURIER",
      "DUE_FROM_CUSTOMER",
      "REFUNDED",
    ]),
    amountBdt: z.number().int().min(1).max(10_000_000),
    receivedByPartnerId: z.string().cuid().optional(),
    senderNumber: z.preprocess(
      (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
      bdPhoneSchema.optional(),
    ),
    transactionId: z.preprocess(
      (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
      transactionIdSchema.optional(),
    ),
    courierName: optionalTrimmedText(80),
    notes: optionalTrimmedText(300),
  })
  .strict()
  .superRefine((payment, ctx) => {
    if (
      (payment.status === "VERIFIED" || payment.status === "REFUNDED") &&
      !payment.receivedByPartnerId
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["receivedByPartnerId"],
        message: "Select which partner received or issued this payment.",
      });
    }
    if (
      payment.status === "PENDING_VERIFICATION" &&
      (payment.method === "CASH" || payment.method === "COD")
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["method"],
        message: "Pending verification payments must use bKash or Nagad.",
      });
    }
    if (
      payment.status === "PENDING_VERIFICATION" &&
      !payment.transactionId
    ) {
      ctx.addIssue({
        code: "custom",
        path: ["transactionId"],
        message: "Transaction ID is required for pending verification.",
      });
    }
  });

/**
 * Owner-only verification payload for
 * PATCH /api/admin/orders/:id/payments/:paymentId/verify
 */
export const verifyPaymentSchema = z
  .object({
    decision: z.enum(["VERIFY", "REJECT"]),
    receivedByPartnerId: z.string().cuid().optional(),
    note: optionalTrimmedText(300),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.decision === "VERIFY" && !data.receivedByPartnerId) {
      ctx.addIssue({
        code: "custom",
        path: ["receivedByPartnerId"],
        message: "Select which partner received this payment.",
      });
    }
    if (data.decision === "REJECT" && !data.note?.trim()) {
      ctx.addIssue({
        code: "custom",
        path: ["note"],
        message: "Add a short reason when rejecting a payment.",
      });
    }
  });

export const settlePaymentSchema = z
  .object({
    receivedByPartnerId: z.string().cuid(),
    method: z.enum(["CASH", "BKASH", "NAGAD"]),
    transactionId: z.preprocess(
      (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
      transactionIdSchema.optional(),
    ),
    notes: optionalTrimmedText(300),
  })
  .strict();

export const adminUpdateOrderNotesSchema = z
  .object({
    adminNote: z
      .string()
      .trim()
      .max(500)
      .nullable()
      .optional()
      .transform((v) => (v === "" ? null : v)),
    courierName: z
      .string()
      .trim()
      .max(80)
      .nullable()
      .optional()
      .transform((v) => (v === "" ? null : v)),
    trackingNumber: z
      .string()
      .trim()
      .max(100)
      .nullable()
      .optional()
      .transform((v) => (v === "" ? null : v)),
  })
  .strict();

export type OrderLineInput = z.infer<typeof orderLineInputSchema>;
export type OrderBundleInput = z.infer<typeof orderBundleInputSchema>;
export type CheckoutPaymentInput = z.infer<typeof checkoutPaymentInputSchema>;
export type PublicCreateOrderInput = z.infer<typeof publicCreateOrderSchema>;
export type PublicTrackOrderQuery = z.infer<typeof publicTrackOrderQuerySchema>;
export type AdminListOrdersQuery = z.infer<typeof adminListOrdersQuerySchema>;
export type AdminDiscountInput = z.infer<typeof adminDiscountInputSchema>;
export type AdminCreateOrderInput = z.infer<typeof adminCreateOrderSchema>;
export type AdminUpdateOrderStatusInput = z.infer<
  typeof adminUpdateOrderStatusSchema
>;
export type AdminReturnInspectInput = z.infer<typeof adminReturnInspectSchema>;
export type AdminRecordPaymentInput = z.infer<typeof adminRecordPaymentSchema>;
export type VerifyPaymentInput = z.infer<typeof verifyPaymentSchema>;
export type SettlePaymentInput = z.infer<typeof settlePaymentSchema>;
export type AdminUpdateOrderNotesInput = z.infer<
  typeof adminUpdateOrderNotesSchema
>;
