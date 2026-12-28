import { normalizeBangladeshPhone } from "@/lib/bd-districts";

export type WalletProvider = "BKASH" | "NAGAD";
export type PaymentMethodId = "BKASH" | "NAGAD" | "COD";
export type PaymentTiming = "FULL" | "ADVANCE_DELIVERY" | "ON_DELIVERY";

export type WalletAccountType = "Personal" | "Merchant" | "Agent";

export type WalletAccountInfo = {
  number: string;
  accountType: WalletAccountType;
  instructionLabel?: string;
};

export type PaymentAccounts = {
  bkash?: WalletAccountInfo;
  nagad?: WalletAccountInfo;
};

export type CheckoutPaymentState = {
  method: PaymentMethodId;
  /** Used when method is COD and Outside Dhaka requires advance delivery charge */
  advanceProvider: WalletProvider;
  /** For bKash / Nagad: pay full order now or delivery charge only (+ rest COD) */
  mfsTiming: "FULL" | "ADVANCE_DELIVERY";
  senderNumber: string;
  transactionId: string;
};

export type PaymentAmountBreakdown = {
  requiresWalletTransfer: boolean;
  walletProvider: WalletProvider | null;
  timing: PaymentTiming;
  /** Display-only amounts; server always recomputes from DB + StoreSettings */
  amountDueNowBdt: number;
  amountOnDeliveryBdt: number;
};

export type NormalizedPaymentPayload = {
  method: PaymentMethodId;
  walletProvider: WalletProvider | null;
  timing: PaymentTiming;
  senderNumber: string | null;
  transactionId: string | null;
};

export type PaymentFieldErrors = {
  senderNumber?: string;
  transactionId?: string;
  walletConfig?: string;
};

export const INITIAL_PAYMENT_STATE: CheckoutPaymentState = {
  method: "BKASH",
  advanceProvider: "BKASH",
  mfsTiming: "FULL",
  senderNumber: "",
  transactionId: "",
};

/**
 * Reuses the shared Bangladesh mobile number normalizer (01XXXXXXXXX).
 */
export function normalizeBdPhone(raw: string): string | null {
  return normalizeBangladeshPhone(raw);
}

/**
 * Normalizes bKash TrxID / Nagad TxnID for storage and unique DB checks.
 */
export function normalizeTransactionId(raw: string): string {
  return raw.replace(/[\s-]+/g, "").toUpperCase();
}

export function isValidTransactionId(raw: string): boolean {
  const normalized = normalizeTransactionId(raw);
  // Typical bKash/Nagad IDs are ~8-12 alphanumeric chars; allow 6-20 safely.
  return /^[A-Z0-9]{6,20}$/.test(normalized);
}

export function formatBdtWhole(amount: number): string {
  const whole = Math.max(0, Math.round(amount));
  return `৳${whole.toLocaleString("en-US")}`;
}

export function getPaymentBreakdown(params: {
  state: CheckoutPaymentState;
  subtotalBdt: number;
  deliveryFeeBdt: number;
  isOutsideDhaka: boolean;
  requireAdvanceOutsideDhaka: boolean;
}): PaymentAmountBreakdown {
  const subtotal = Math.max(0, Math.round(params.subtotalBdt));
  const delivery = Math.max(0, Math.round(params.deliveryFeeBdt));
  const total = subtotal + delivery;

  if (params.state.method === "COD") {
    if (
      params.isOutsideDhaka &&
      params.requireAdvanceOutsideDhaka &&
      delivery > 0
    ) {
      return {
        requiresWalletTransfer: true,
        walletProvider: params.state.advanceProvider,
        timing: "ADVANCE_DELIVERY",
        amountDueNowBdt: delivery,
        amountOnDeliveryBdt: subtotal,
      };
    }

    return {
      requiresWalletTransfer: false,
      walletProvider: null,
      timing: "ON_DELIVERY",
      amountDueNowBdt: 0,
      amountOnDeliveryBdt: total,
    };
  }

  if (params.state.mfsTiming === "ADVANCE_DELIVERY" && delivery > 0) {
    return {
      requiresWalletTransfer: true,
      walletProvider: params.state.method,
      timing: "ADVANCE_DELIVERY",
      amountDueNowBdt: delivery,
      amountOnDeliveryBdt: subtotal,
    };
  }

  return {
    requiresWalletTransfer: true,
    walletProvider: params.state.method,
    timing: "FULL",
    amountDueNowBdt: total,
    amountOnDeliveryBdt: 0,
  };
}

export function validatePaymentStep(params: {
  state: CheckoutPaymentState;
  subtotalBdt: number;
  deliveryFeeBdt: number;
  isOutsideDhaka: boolean;
  requireAdvanceOutsideDhaka: boolean;
  accounts: PaymentAccounts;
}): {
  valid: boolean;
  errors: PaymentFieldErrors;
  breakdown: PaymentAmountBreakdown;
} {
  const breakdown = getPaymentBreakdown(params);
  const errors: PaymentFieldErrors = {};

  if (breakdown.requiresWalletTransfer && breakdown.walletProvider) {
    const label = breakdown.walletProvider === "BKASH" ? "bKash" : "Nagad";
    const walletInfo =
      breakdown.walletProvider === "BKASH"
        ? params.accounts.bkash
        : params.accounts.nagad;

    if (!walletInfo?.number.trim()) {
      errors.walletConfig = `${label} receiving number is not configured yet. Please choose another option or order via WhatsApp.`;
    }

    if (!normalizeBdPhone(params.state.senderNumber)) {
      errors.senderNumber =
        "Enter a valid 11-digit BD number (e.g. 01712-345678).";
    }

    if (!isValidTransactionId(params.state.transactionId)) {
      const idName = breakdown.walletProvider === "BKASH" ? "TrxID" : "TxnID";
      errors.transactionId = `Enter a valid ${idName} (6–20 letters and numbers).`;
    }
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors,
    breakdown,
  };
}

/**
 * Payload sent to POST /api/orders.
 * Notice prices/totals are intentionally excluded — the server recomputes them.
 */
export function buildNormalizedPaymentPayload(params: {
  state: CheckoutPaymentState;
  subtotalBdt: number;
  deliveryFeeBdt: number;
  isOutsideDhaka: boolean;
  requireAdvanceOutsideDhaka: boolean;
}): NormalizedPaymentPayload {
  const breakdown = getPaymentBreakdown(params);

  if (!breakdown.requiresWalletTransfer) {
    return {
      method: "COD",
      walletProvider: null,
      timing: "ON_DELIVERY",
      senderNumber: null,
      transactionId: null,
    };
  }

  return {
    method: params.state.method,
    walletProvider: breakdown.walletProvider,
    timing: breakdown.timing,
    senderNumber: normalizeBdPhone(params.state.senderNumber),
    transactionId: normalizeTransactionId(params.state.transactionId),
  };
}
