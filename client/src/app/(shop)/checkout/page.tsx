import type { Metadata } from "next";
import { Checkout } from "@/components/ui/checkout-block";
import { loadPublicCheckoutSettings } from "@/lib/public-checkout-settings-server";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Checkout | LA ESPERANZA",
  description: "Complete your LA ESPERANZA fragrance order.",
};

export default async function CheckoutPage() {
  const { deliverySettings, accounts } = await loadPublicCheckoutSettings();

  return (
    <main>
      <Checkout accounts={accounts} deliverySettings={deliverySettings} />
    </main>
  );
}
