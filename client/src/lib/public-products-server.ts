import { unstable_cache } from "next/cache";
import type {
  PublicProduct,
  PublicProductListResponse,
} from "./public-products";

const API_SERVER_URL = (
  process.env.API_SERVER_URL ?? "http://localhost:4000"
).replace(/\/$/, "");

export const PUBLIC_PRODUCTS_CACHE_TAG = "public-products";
const PUBLIC_PRODUCTS_REVALIDATE_SECONDS = 60;
const FETCH_TIMEOUT_MS = 5000;

function isValidPublicProductList(
  payload: unknown,
): payload is PublicProductListResponse {
  if (typeof payload !== "object" || payload === null) return false;
  const record = payload as Record<string, unknown>;
  return Array.isArray(record.items);
}

/**
 * Fetches active products directly from the Express API.
 * Throws on any network or HTTP failure so unstable_cache NEVER caches
 * an error state or an empty fallback caused by an API outage.
 */
async function fetchActivePublicProductsFromApi(): Promise<PublicProduct[]> {
  const res = await fetch(`${API_SERVER_URL}/api/products?page=1&pageSize=24`, {
    method: "GET",
    cache: "no-store",
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });

  if (!res.ok) {
    throw new Error(`Public products API responded with status ${res.status}`);
  }

  const payload: unknown = await res.json();
  if (!isValidPublicProductList(payload)) {
    throw new Error("Public products API returned an invalid payload");
  }

  return payload.items;
}

const getCachedActiveProducts = unstable_cache(
  fetchActivePublicProductsFromApi,
  ["public-products-home-v1"],
  {
    revalidate: PUBLIC_PRODUCTS_REVALIDATE_SECONDS,
    tags: [PUBLIC_PRODUCTS_CACHE_TAG],
  },
);

export type PublicCatalogLoadResult =
  | { status: "ok"; products: PublicProduct[] }
  | { status: "error"; products: PublicProduct[] };

export async function loadHomePublicProducts(): Promise<PublicCatalogLoadResult> {
  try {
    const products = await getCachedActiveProducts();
    return { status: "ok", products };
  } catch {
    return { status: "error", products: [] };
  }
}
