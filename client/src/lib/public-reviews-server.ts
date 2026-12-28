import { unstable_cache } from "next/cache";
import type { PublicReview } from "./public-reviews";

const API_SERVER_URL = (
  process.env.API_SERVER_URL ?? "http://localhost:4000"
).replace(/\/$/, "");

export const PUBLIC_REVIEWS_CACHE_TAG = "public-reviews";
const REVIEWS_REVALIDATE_SECONDS = 60;
const FETCH_TIMEOUT_MS = 5000;

function isValidPublicReviewList(
  payload: unknown,
): payload is { items: PublicReview[] } {
  if (typeof payload !== "object" || payload === null) return false;
  const record = payload as Record<string, unknown>;
  return Array.isArray(record.items);
}

/**
 * Throws on any API or network failure so unstable_cache never caches
 * a failed fetch or empty fallback caused by an outage.
 */
async function fetchPublicReviewsFromApi(): Promise<PublicReview[]> {
  const res = await fetch(`${API_SERVER_URL}/api/reviews`, {
    method: "GET",
    cache: "no-store",
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });

  if (!res.ok) {
    throw new Error(`Public reviews API responded with status ${res.status}`);
  }

  const payload: unknown = await res.json();
  if (!isValidPublicReviewList(payload)) {
    throw new Error("Public reviews API returned an invalid payload");
  }

  return payload.items;
}

const getCachedPublicReviews = unstable_cache(
  fetchPublicReviewsFromApi,
  ["public-reviews-home-v1"],
  {
    revalidate: REVIEWS_REVALIDATE_SECONDS,
    tags: [PUBLIC_REVIEWS_CACHE_TAG],
  },
);

export async function loadPublicReviews(): Promise<PublicReview[]> {
  try {
    return await getCachedPublicReviews();
  } catch {
    return [];
  }
}
