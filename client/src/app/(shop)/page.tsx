import { connection } from "next/server";
import { KnockoutStorefront } from "@/components/shop/knockout-storefront";
import { loadPublicDeliverySettings } from "@/lib/public-delivery-server";
import { loadHomePublicProducts } from "@/lib/public-products-server";

export default async function HomePage() {
  // Defer rendering to request time so production builds succeed even when the API
  // server is stopped, while successful API responses stay cached via unstable_cache.
  await connection();
  const [catalogResult, deliverySettings] = await Promise.all([
    loadHomePublicProducts(),
    loadPublicDeliverySettings(),
  ]);

  return (
    <KnockoutStorefront
      catalogError={catalogResult.status === "error"}
      deliverySettings={deliverySettings}
      products={catalogResult.products}
    />
  );
}
