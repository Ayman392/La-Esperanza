import type { Metadata } from "next";
import { Checkout } from "@/components/ui/checkout-block";
import { loadPublicCheckoutSettings } from "@/lib/public-checkout-settings-server";
import type { BagBundleType } from "@/lib/shop-bag";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Checkout | LA ESPERANZA",
  description: "Complete your LA ESPERANZA fragrance order.",
};

interface CheckoutPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

function parseInitialBundleParam(
  raw: string | string[] | undefined,
): BagBundleType | null {
  const val = (Array.isArray(raw) ? raw[0] : raw)?.trim().toLowerCase();
  if (val === "15ml" || val === "pick_3_15ml") return "PICK_3_15ML";
  if (val === "30ml" || val === "pick_3_30ml") return "PICK_3_30ML";
  return null;
}

export default async function CheckoutPage({
  searchParams,
}: CheckoutPageProps) {
  const [{ deliverySettings, accounts, promoSettings }, params] =
    await Promise.all([loadPublicCheckoutSettings(), searchParams]);

  const initialBundleOpen = parseInitialBundleParam(params.bundle);

  return (
    <main>
      <Checkout
        accounts={accounts}
        deliverySettings={deliverySettings}
        initialBundleOpen={initialBundleOpen}
        promoSettings={promoSettings}
      />
    </main>
  );
}
