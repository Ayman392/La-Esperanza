import AdminEmptyPanel from "@/components/admin/admin-empty-panel";
import AdminErrorState from "@/components/admin/admin-error-state";
import AdminPageHeader from "@/components/admin/admin-page-header";
import { checkAdminSession } from "@/lib/admin-auth";
import type { Metadata } from "next";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Stock | LA ESPERANZA Admin",
};

export default async function AdminStockPage() {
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
    <>
      <AdminPageHeader
        description="Track finished bottles, testers, batches, and adjustments."
        title="Stock"
      />
      <AdminEmptyPanel title="No stock data connected yet" />
    </>
  );
}
