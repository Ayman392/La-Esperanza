export async function triggerPublicProductsRevalidate(): Promise<void> {
  try {
    await fetch("/revalidate-products", {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
    });
  } catch {
    // Best-effort refresh; 60s server revalidation remains as fallback.
  }
}
