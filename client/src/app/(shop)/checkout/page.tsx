import type { Metadata } from "next";
import { Checkout } from "@/components/ui/checkout-block";
import { loadPublicDeliverySettings } from "@/lib/public-delivery-server";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Checkout | LA ESPERANZA",
  description: "Complete your LA ESPERANZA fragrance order.",
};

export default async function CheckoutPage() {
  const deliverySettings = await loadPublicDeliverySettings();

  return (
    <main>
      <Checkout deliverySettings={deliverySettings} />
    </main>
  );
}
