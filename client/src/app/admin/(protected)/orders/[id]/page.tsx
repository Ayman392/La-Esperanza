import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import AdminErrorState from "@/components/admin/admin-error-state";
import AdminPageHeader from "@/components/admin/admin-page-header";
import OrderDetailClient from "@/components/admin/orders/order-detail-client";
import { checkAdminSession } from "@/lib/admin-auth";
import { fetchAdminOrderDetailServer } from "@/lib/admin-orders-api";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Order Detail | LA ESPERANZA Admin",
};

export default async function AdminOrderDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  const [session, detailRes] = await Promise.all([
    checkAdminSession(),
    fetchAdminOrderDetailServer(id),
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

  if (detailRes.status === "not-found") {
    return (
      <>
        <AdminPageHeader
          actions={
            <Link className="gd-secondary" href="/admin/orders">
              Back to Orders
            </Link>
          }
          description="This order could not be found."
          title="Order not found"
        />
        <section className="gd-panel">
          <p className="text-sm" style={{ color: "var(--gd-muted)" }}>
            The requested order ID does not exist or may have been removed from
            a test environment.
          </p>
        </section>
      </>
    );
  }

  if (detailRes.status === "error") {
    return <AdminErrorState message={detailRes.message} />;
  }

  return <OrderDetailClient initialOrder={detailRes.order} />;
}
