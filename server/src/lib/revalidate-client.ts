import { env } from "../config/env.js";

const REVALIDATE_TIMEOUT_MS = 2500;

export type PublicProductsRevalidator = () => Promise<void> | void;

/**
 * Best-effort server-to-Next.js revalidation trigger for the "public-products"
 * cache tag after a committed stock availability flip. Uses a short timeout
 * and swallows failures so an order mutation never fails due to cache refresh.
 */
export async function defaultRevalidatePublicProducts(): Promise<void> {
  const secret = env.INTERNAL_REVALIDATE_SECRET;
  if (!secret || env.NODE_ENV === "test") {
    return;
  }

  try {
    await fetch(`${env.CLIENT_ORIGIN}/revalidate-products`, {
      method: "POST",
      headers: {
        "x-revalidate-secret": secret,
      },
      signal: AbortSignal.timeout(REVALIDATE_TIMEOUT_MS),
    });
  } catch {
    // Best-effort refresh; 60s revalidation TTL remains as fallback.
  }
}

export function firePublicProductsRevalidate(
  revalidator?: PublicProductsRevalidator,
): void {
  const fn = revalidator ?? defaultRevalidatePublicProducts;
  void Promise.resolve()
    .then(() => fn())
    .catch(() => {
      // Never propagate revalidation errors into request handlers.
    });
}
