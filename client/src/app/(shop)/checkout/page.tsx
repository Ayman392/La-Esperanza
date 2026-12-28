import type { Metadata } from "next";
import { Checkout } from "@/components/ui/checkout-block";
import type {
  PaymentAccounts,
  WalletAccountType,
} from "@/lib/checkout-payment";
import { loadPublicDeliverySettings } from "@/lib/public-delivery-server";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Checkout | LA ESPERANZA",
  description: "Complete your LA ESPERANZA fragrance order.",
};

function parseWalletAccountType(raw: string | undefined): WalletAccountType {
  const normalized = raw?.trim().toLowerCase();
  if (normalized === "merchant") return "Merchant";
  if (normalized === "agent") return "Agent";
  return "Personal";
}

function readPublicPaymentAccounts(): PaymentAccounts {
  const accounts: PaymentAccounts = {};

  const bkashNumber = process.env.NEXT_PUBLIC_BKASH_NUMBER?.trim();
  if (bkashNumber) {
    accounts.bkash = {
      number: bkashNumber,
      accountType: parseWalletAccountType(process.env.NEXT_PUBLIC_BKASH_TYPE),
    };
  }

  const nagadNumber = process.env.NEXT_PUBLIC_NAGAD_NUMBER?.trim();
  if (nagadNumber) {
    accounts.nagad = {
      number: nagadNumber,
      accountType: parseWalletAccountType(process.env.NEXT_PUBLIC_NAGAD_TYPE),
    };
  }

  return accounts;
}

export default async function CheckoutPage() {
  const deliverySettings = await loadPublicDeliverySettings();
  const accounts = readPublicPaymentAccounts();

  return (
    <main>
      <Checkout accounts={accounts} deliverySettings={deliverySettings} />
    </main>
  );
}
