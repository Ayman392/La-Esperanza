import type { Metadata } from "next";
import { TrackOrderClient } from "@/components/shop/track-order-client";
import { sanitizeOrderNumberInput } from "@/lib/track-order-api";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Track Order | LA ESPERANZA",
  description:
    "Check the latest status of your LA ESPERANZA perfume order using your order number and phone number.",
};

interface TrackPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function TrackOrderPage({ searchParams }: TrackPageProps) {
  const params = await searchParams;
  const rawOrder = Array.isArray(params.order) ? params.order[0] : params.order;
  const initialOrderNumber =
    typeof rawOrder === "string" ? sanitizeOrderNumberInput(rawOrder) : "";

  return (
    <main>
      <TrackOrderClient initialOrderNumber={initialOrderNumber} />
    </main>
  );
}
