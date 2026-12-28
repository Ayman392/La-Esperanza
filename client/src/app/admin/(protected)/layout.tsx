import AdminErrorState from "@/components/admin/admin-error-state";
import AdminShell from "@/components/admin/admin-shell";
import { checkAdminSession } from "@/lib/admin-auth";
import { redirect } from "next/navigation";
import type { ReactNode } from "react";

export const dynamic = "force-dynamic";

export default async function ProtectedAdminLayout({
  children,
}: Readonly<{
  children: ReactNode;
}>) {
  const session = await checkAdminSession();

  if (session.status === "error") {
    return <AdminErrorState message={session.message} />;
  }

  if (session.status === "needs-2fa-setup") {
    redirect("/admin/setup-2fa");
  }

  if (session.status !== "ok") {
    redirect("/admin/login");
  }

  return (
    <AdminShell
      owner={session.owner}
      sessionNeedsRefresh={session.sessionNeedsRefresh}
    >
      {children}
    </AdminShell>
  );
}
