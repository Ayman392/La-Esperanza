import type { Metadata } from "next";
import { redirect } from "next/navigation";
import AdminErrorState from "@/components/admin/admin-error-state";
import OrdersListClient from "@/components/admin/orders/orders-list-client";
import { checkAdminSession } from "@/lib/admin-auth";
import { fetchAdminOrdersServer } from "@/lib/admin-orders-api";
import { parseAdminOrdersFilters } from "@/lib/admin-orders-types";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Orders | LA ESPERANZA Admin",
};

export default async function AdminOrdersPage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string;
    status?: string;
    paymentStatus?: string;
    channel?: string;
    deliveryArea?: string;
    page?: string;
  }>;
}) {
  const rawParams = await searchParams;
  const initialFilters = parseAdminOrdersFilters(rawParams);

  const [session, ordersRes] = await Promise.all([
    checkAdminSession(),
    fetchAdminOrdersServer(initialFilters),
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

  if (ordersRes.status === "error") {
    return <AdminErrorState message={ordersRes.message} />;
  }

  return (
    <OrdersListClient
      initialData={ordersRes.data}
      initialFilters={initialFilters}
    />
  );
}
