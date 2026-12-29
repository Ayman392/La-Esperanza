import type { Metadata } from "next";
import { redirect } from "next/navigation";
import AdminErrorState from "@/components/admin/admin-error-state";
import NewOrderClient from "@/components/admin/orders/new-order-client";
import { checkAdminSession } from "@/lib/admin-auth";
import { fetchAdminOrdersMetaServer } from "@/lib/admin-orders-api";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "New Order / Quick Sale | LA ESPERANZA Admin",
};

export default async function AdminNewOrderPage() {
  const [session, metaRes] = await Promise.all([
    checkAdminSession(),
    fetchAdminOrdersMetaServer(),
  ]);

  if (session.status === "error") {
    return <AdminErrorState message={session.message} />;
  }
  if (session.status === "needs-2fa-setup") {
    redirect("/admin/setup-2fa");
  }
  if (session.status !== "ok") {
    redirect("/admin/login");
  }

  if (metaRes.status === "error") {
    return <AdminErrorState message={metaRes.message} />;
  }

  return <NewOrderClient meta={metaRes.meta} />;
}
