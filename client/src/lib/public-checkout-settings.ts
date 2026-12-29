import type {
  PaymentAccounts,
  WalletAccountInfo,
  WalletAccountType,
} from "./checkout-payment";
import {
  FALLBACK_DELIVERY_SETTINGS,
  type PublicDeliverySettings,
} from "./public-delivery";

export interface PublicCheckoutPromoSettings {
  bundle3x15mlPriceBdt: number;
  bundle3x30mlPriceBdt: number;
  minStandaloneTesters: number;
  freeTesterOn3x15mlEnabled: boolean;
  freeTesterEvery15mlCount: number;
  freeTesterAppliesToBundle: boolean;
}

export interface LoadedPublicCheckoutSettings {
  deliverySettings: PublicDeliverySettings;
  accounts: PaymentAccounts;
  promoSettings: PublicCheckoutPromoSettings;
}

export const FALLBACK_PROMO_SETTINGS: PublicCheckoutPromoSettings = {
  bundle3x15mlPriceBdt: 1099,
  bundle3x30mlPriceBdt: 1999,
  minStandaloneTesters: 3,
  freeTesterOn3x15mlEnabled: true,
  freeTesterEvery15mlCount: 3,
  freeTesterAppliesToBundle: true,
};

function parseWalletInfo(raw: unknown): WalletAccountInfo | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const record = raw as Record<string, unknown>;
  if (typeof record.number !== "string" || record.number.trim().length === 0) {
    return undefined;
  }
  const typeRaw = record.accountType;
  const accountType: WalletAccountType =
    typeRaw === "Merchant" || typeRaw === "Agent" ? typeRaw : "Personal";

  return {
    number: record.number.trim(),
    accountType,
  };
}

function parseDelivery(raw: unknown): PublicDeliverySettings | null {
  if (typeof raw !== "object" || raw === null) return null;
  const record = raw as Record<string, unknown>;
  if (
    typeof record.insideDhakaBdt !== "number" ||
    !Number.isInteger(record.insideDhakaBdt) ||
    record.insideDhakaBdt < 0 ||
    typeof record.outsideDhakaBdt !== "number" ||
    !Number.isInteger(record.outsideDhakaBdt) ||
    record.outsideDhakaBdt < 0 ||
    typeof record.requireAdvanceOutsideDhaka !== "boolean"
  ) {
    return null;
  }
  return {
    insideDhakaBdt: record.insideDhakaBdt,
    outsideDhakaBdt: record.outsideDhakaBdt,
    requireAdvanceOutsideDhaka: record.requireAdvanceOutsideDhaka,
  };
}

function parsePromos(raw: unknown): PublicCheckoutPromoSettings | null {
  if (typeof raw !== "object" || raw === null) return null;
  const record = raw as Record<string, unknown>;
  if (
    typeof record.bundle3x15mlPriceBdt !== "number" ||
    !Number.isInteger(record.bundle3x15mlPriceBdt) ||
    record.bundle3x15mlPriceBdt < 0 ||
    typeof record.bundle3x30mlPriceBdt !== "number" ||
    !Number.isInteger(record.bundle3x30mlPriceBdt) ||
    record.bundle3x30mlPriceBdt < 0 ||
    typeof record.minStandaloneTesters !== "number" ||
    !Number.isInteger(record.minStandaloneTesters) ||
    record.minStandaloneTesters < 1 ||
    typeof record.freeTesterOn3x15mlEnabled !== "boolean" ||
    typeof record.freeTesterEvery15mlCount !== "number" ||
    !Number.isInteger(record.freeTesterEvery15mlCount) ||
    record.freeTesterEvery15mlCount < 1 ||
    typeof record.freeTesterAppliesToBundle !== "boolean"
  ) {
    return null;
  }
  return {
    bundle3x15mlPriceBdt: record.bundle3x15mlPriceBdt,
    bundle3x30mlPriceBdt: record.bundle3x30mlPriceBdt,
    minStandaloneTesters: record.minStandaloneTesters,
    freeTesterOn3x15mlEnabled: record.freeTesterOn3x15mlEnabled,
    freeTesterEvery15mlCount: record.freeTesterEvery15mlCount,
    freeTesterAppliesToBundle: record.freeTesterAppliesToBundle,
  };
}

export function getFallbackCheckoutSettings(): LoadedPublicCheckoutSettings {
  return {
    deliverySettings: { ...FALLBACK_DELIVERY_SETTINGS },
    accounts: {},
    promoSettings: { ...FALLBACK_PROMO_SETTINGS },
  };
}

export function parsePublicCheckoutSettingsPayload(
  payload: unknown,
): LoadedPublicCheckoutSettings {
  if (typeof payload !== "object" || payload === null) {
    return getFallbackCheckoutSettings();
  }

  const checkout = (payload as { checkout?: unknown }).checkout;
  if (typeof checkout !== "object" || checkout === null) {
    return getFallbackCheckoutSettings();
  }

  const record = checkout as {
    delivery?: unknown;
    wallets?: { bkash?: unknown; nagad?: unknown };
    promos?: unknown;
  };

  const deliverySettings =
    parseDelivery(record.delivery) ?? { ...FALLBACK_DELIVERY_SETTINGS };
  const promoSettings =
    parsePromos(record.promos) ?? { ...FALLBACK_PROMO_SETTINGS };

  const accounts: PaymentAccounts = {};
  const bkash = parseWalletInfo(record.wallets?.bkash);
  const nagad = parseWalletInfo(record.wallets?.nagad);
  if (bkash) accounts.bkash = bkash;
  if (nagad) accounts.nagad = nagad;

  return { deliverySettings, accounts, promoSettings };
}
