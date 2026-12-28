import AdminErrorState from "@/components/admin/admin-error-state";
import StockClient from "@/components/admin/stock/stock-client";
import { checkAdminSession } from "@/lib/admin-auth";
import {
  fetchAdminStockMovementsServer,
  fetchAdminStockOverviewServer,
} from "@/lib/admin-stock-api";
import type { Metadata } from "next";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Stock | LA ESPERANZA Admin",
};

export default async function AdminStockPage({
  searchParams,
}: {
  searchParams: Promise<{ lowStockOnly?: string }>;
}) {
  const params = await searchParams;
  const initialLowStockOnly = params.lowStockOnly === "true";

  const [session, overviewRes, movementsRes] = await Promise.all([
    checkAdminSession(),
    fetchAdminStockOverviewServer({ lowStockOnly: initialLowStockOnly }),
    fetchAdminStockMovementsServer(),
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

  if (overviewRes.status === "error") {
    return <AdminErrorState message={overviewRes.message} />;
  }
  if (movementsRes.status === "error") {
    return <AdminErrorState message={movementsRes.message} />;
  }

  return (
    <StockClient
      initialLowStockOnly={initialLowStockOnly}
      initialMovements={movementsRes.data}
      initialOverview={overviewRes.data}
    />
  );
}
