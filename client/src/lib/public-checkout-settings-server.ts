import {
  getFallbackCheckoutSettings,
  parsePublicCheckoutSettingsPayload,
  type LoadedPublicCheckoutSettings,
} from "./public-checkout-settings";

const API_SERVER_URL = (
  process.env.API_SERVER_URL ?? "http://localhost:4000"
).replace(/\/$/, "");

const FETCH_TIMEOUT_MS = 5000;

export type { LoadedPublicCheckoutSettings };

/**
 * Loads live delivery fees, bKash/Nagad receiving wallets, and bundle/tester
 * promo rules from Express (GET /api/settings/checkout) with cache: "no-store".
 * On failure, falls back to safe defaults and empty wallets ({}) — never fake
 * wallet numbers.
 */
export async function loadPublicCheckoutSettings(): Promise<LoadedPublicCheckoutSettings> {
  try {
    const res = await fetch(`${API_SERVER_URL}/api/settings/checkout`, {
      method: "GET",
      cache: "no-store",
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });

    if (!res.ok) {
      return getFallbackCheckoutSettings();
    }

    const payload: unknown = await res.json();
    return parsePublicCheckoutSettingsPayload(payload);
  } catch {
    return getFallbackCheckoutSettings();
  }
}
