import type { Metadata } from "next";
import SetupTwoFactorClient from "./setup-2fa-client";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Set Up Two-Factor Authentication | LA ESPERANZA",
  description: "Required two-factor authentication setup for LA ESPERANZA Owners",
};

export default function AdminSetupTwoFactorPage() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-brand-brown px-4 py-12">
      <SetupTwoFactorClient />
    </main>
  );
}
