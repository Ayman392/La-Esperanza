import type { Metadata } from "next";
import TwoFactorClient from "./two-factor-client";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Two-Factor Verification | LA ESPERANZA",
  description: "Verify your Owner sign-in with an authenticator or backup code",
};

export default function AdminTwoFactorPage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-brand-brown px-4 py-12">
      <TwoFactorClient />
    </main>
  );
}
