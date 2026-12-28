import AdminDashboardView from "@/components/admin/admin-dashboard-view";
import AdminErrorState from "@/components/admin/admin-error-state";
import { checkAdminSession } from "@/lib/admin-auth";
import { fetchAdminStockSummaryServer } from "@/lib/admin-stock-api";
import type { Metadata } from "next";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Dashboard | LA ESPERANZA Admin",
  description: "Daily overview for LA ESPERANZA admin",
};

export default async function AdminDashboardPage() {
  const [session, stockSummaryRes] = await Promise.all([
    checkAdminSession(),
    fetchAdminStockSummaryServer(),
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

  const lowStockCount =
    stockSummaryRes.status === "ok"
      ? stockSummaryRes.summary.lowStockCount
      : null;

  return <AdminDashboardView liveLowStockCount={lowStockCount} />;
}
