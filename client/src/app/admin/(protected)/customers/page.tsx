import AdminErrorState from "@/components/admin/admin-error-state";
import CustomersListClient from "@/components/admin/customers/customers-list-client";
import { checkAdminSession } from "@/lib/admin-auth";
import { fetchAdminCustomersServer } from "@/lib/admin-customers-api";
import { parseAdminCustomersFilters } from "@/lib/admin-customers-types";
import type { Metadata } from "next";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Customers | LA ESPERANZA Admin",
};

interface AdminCustomersPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function AdminCustomersPage({
  searchParams,
}: AdminCustomersPageProps) {
  const params = await searchParams;
  const initialFilters = parseAdminCustomersFilters(params);

  const [session, customersResult] = await Promise.all([
    checkAdminSession(),
    fetchAdminCustomersServer(initialFilters),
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

  if (customersResult.status === "error") {
    return <AdminErrorState message={customersResult.message} />;
  }

  return (
    <CustomersListClient
      initialData={customersResult.data}
      initialFilters={initialFilters}
    />
  );
}
