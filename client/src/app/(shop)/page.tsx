import { connection } from "next/server";
import { KnockoutStorefront } from "@/components/shop/knockout-storefront";
import { loadHomePublicProducts } from "@/lib/public-products-server";

export default async function HomePage() {
  // Defer rendering to request time so production builds succeed even when the API
  // server is stopped, while successful catalog responses stay cached via unstable_cache.
  await connection();
  const result = await loadHomePublicProducts();

  return (
    <KnockoutStorefront
      catalogError={result.status === "error"}
      products={result.products}
    />
  );
}
