import AdminErrorState from "@/components/admin/admin-error-state";
import SettingsClient from "@/components/admin/settings/settings-client";
import { checkAdminSession } from "@/lib/admin-auth";
import { fetchAdminSettingsServer } from "@/lib/admin-settings-api";
import type { Metadata } from "next";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Store Settings | LA ESPERANZA Admin",
};

export default async function AdminSettingsPage() {
  const [session, settingsResult] = await Promise.all([
    checkAdminSession(),
    fetchAdminSettingsServer(),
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

  if (settingsResult.status === "error") {
    return <AdminErrorState message={settingsResult.message} />;
  }

  return <SettingsClient initialData={settingsResult.data} />;
}
