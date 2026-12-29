import type {
  PaymentAccounts,
  WalletAccountInfo,
  WalletAccountType,
} from "./checkout-payment";
import {
  FALLBACK_DELIVERY_SETTINGS,
  type PublicDeliverySettings,
} from "./public-delivery";

const API_SERVER_URL = (
  process.env.API_SERVER_URL ?? "http://localhost:4000"
).replace(/\/$/, "");

const FETCH_TIMEOUT_MS = 5000;

export interface LoadedPublicCheckoutSettings {
  deliverySettings: PublicDeliverySettings;
  accounts: PaymentAccounts;
}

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

/**
 * Loads live delivery fees and bKash/Nagad receiving wallets from Express
 * (GET /api/settings/checkout) with cache: "no-store". On failure, falls back
 * to default delivery fees and empty wallets ({}) — never fake wallet numbers.
 */
export async function loadPublicCheckoutSettings(): Promise<LoadedPublicCheckoutSettings> {
  try {
    const res = await fetch(`${API_SERVER_URL}/api/settings/checkout`, {
      method: "GET",
      cache: "no-store",
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });

    if (!res.ok) {
      return {
        deliverySettings: { ...FALLBACK_DELIVERY_SETTINGS },
        accounts: {},
      };
    }

    const payload = (await res.json()) as {
      checkout?: {
        delivery?: unknown;
        wallets?: { bkash?: unknown; nagad?: unknown };
      };
    };

    const deliverySettings =
      parseDelivery(payload?.checkout?.delivery) ?? {
        ...FALLBACK_DELIVERY_SETTINGS,
      };

    const accounts: PaymentAccounts = {};
    const bkash = parseWalletInfo(payload?.checkout?.wallets?.bkash);
    const nagad = parseWalletInfo(payload?.checkout?.wallets?.nagad);
    if (bkash) accounts.bkash = bkash;
    if (nagad) accounts.nagad = nagad;

    return { deliverySettings, accounts };
  } catch {
    return {
      deliverySettings: { ...FALLBACK_DELIVERY_SETTINGS },
      accounts: {},
    };
  }
}
