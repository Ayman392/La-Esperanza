import { unstable_cache } from "next/cache";
import {
  FALLBACK_DELIVERY_SETTINGS,
  type PublicDeliverySettings,
} from "./public-delivery";

const API_SERVER_URL = (
  process.env.API_SERVER_URL ?? "http://localhost:4000"
).replace(/\/$/, "");

export const PUBLIC_DELIVERY_CACHE_TAG = "public-delivery-settings";
const DELIVERY_REVALIDATE_SECONDS = 60;
const FETCH_TIMEOUT_MS = 5000;

function isValidDeliverySettings(
  value: unknown,
): value is PublicDeliverySettings {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.insideDhakaBdt === "number" &&
    Number.isInteger(record.insideDhakaBdt) &&
    record.insideDhakaBdt >= 0 &&
    typeof record.outsideDhakaBdt === "number" &&
    Number.isInteger(record.outsideDhakaBdt) &&
    record.outsideDhakaBdt >= 0 &&
    typeof record.requireAdvanceOutsideDhaka === "boolean"
  );
}

/**
 * Throws on any API or network failure so unstable_cache never caches
 * a failed fetch; loadPublicDeliverySettings falls back to defaults.
 */
async function fetchPublicDeliverySettingsFromApi(): Promise<PublicDeliverySettings> {
  const res = await fetch(`${API_SERVER_URL}/api/settings/delivery`, {
    method: "GET",
    cache: "no-store",
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });

  if (!res.ok) {
    throw new Error(`Delivery settings API responded with status ${res.status}`);
  }

  const payload = (await res.json()) as { delivery?: unknown };
  if (!isValidDeliverySettings(payload?.delivery)) {
    throw new Error("Delivery settings API returned an invalid payload");
  }

  return payload.delivery;
}

const getCachedPublicDeliverySettings = unstable_cache(
  fetchPublicDeliverySettingsFromApi,
  ["public-delivery-settings-v1"],
  {
    revalidate: DELIVERY_REVALIDATE_SECONDS,
    tags: [PUBLIC_DELIVERY_CACHE_TAG],
  },
);

export async function loadPublicDeliverySettings(): Promise<PublicDeliverySettings> {
  try {
    return await getCachedPublicDeliverySettings();
  } catch {
    return { ...FALLBACK_DELIVERY_SETTINGS };
  }
}
