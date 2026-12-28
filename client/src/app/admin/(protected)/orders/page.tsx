import AdminEmptyPanel from "@/components/admin/admin-empty-panel";
import AdminErrorState from "@/components/admin/admin-error-state";
import AdminPageHeader from "@/components/admin/admin-page-header";
import { checkAdminSession } from "@/lib/admin-auth";
import type { Metadata } from "next";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Orders | LA ESPERANZA Admin",
};

export default async function AdminOrdersPage() {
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
        description="Manage storefront, social, and quick-sale orders."
        title="Orders"
      />
      <AdminEmptyPanel title="No orders connected yet" />
    </>
  );
}
