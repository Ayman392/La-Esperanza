import { checkAdminSession } from "@/lib/admin-auth";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import AdminLoginClient from "./admin-login-client";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Admin Sign In | LA ESPERANZA",
  description: "Owner sign in for LA ESPERANZA admin",
};

export default async function AdminLoginPage() {
  const session = await checkAdminSession();
  if (session.status === "ok") {
    redirect("/admin");
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-brand-brown px-4 py-12">
      <div className="w-full max-w-sm rounded-xl border border-accent bg-background p-6 text-foreground shadow-sm sm:p-8">
        <AdminLoginClient />
      </div>
    </main>
  );
}
