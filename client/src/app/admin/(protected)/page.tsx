import AdminDashboardView from "@/components/admin/admin-dashboard-view";
import AdminErrorState from "@/components/admin/admin-error-state";
import { checkAdminSession } from "@/lib/admin-auth";
import { fetchAdminOverviewServer } from "@/lib/admin-overview-api";
import { parseAdminOverviewRange } from "@/lib/admin-overview-types";
import type { Metadata } from "next";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Dashboard | LA ESPERANZA Admin",
  description: "Live overview for LA ESPERANZA admin",
};

interface AdminDashboardPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function AdminDashboardPage({
  searchParams,
}: AdminDashboardPageProps) {
  const params = await searchParams;
  const initialRange = parseAdminOverviewRange(params.range);

  const [session, overviewRes] = await Promise.all([
    checkAdminSession(),
    fetchAdminOverviewServer(initialRange),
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

  return <AdminDashboardView initialData={overviewRes.data} />;
}
