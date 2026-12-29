import AdminErrorState from "@/components/admin/admin-error-state";
import ExpensesClient from "@/components/admin/expenses/expenses-client";
import { checkAdminSession } from "@/lib/admin-auth";
import { fetchAdminExpensesServer } from "@/lib/admin-expenses-api";
import { parseAdminExpensesFilters } from "@/lib/admin-expenses-types";
import type { Metadata } from "next";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Expenses | LA ESPERANZA Admin",
};

interface AdminExpensesPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function AdminExpensesPage({
  searchParams,
}: AdminExpensesPageProps) {
  const params = await searchParams;
  const initialFilters = parseAdminExpensesFilters(params);

  const [session, expensesResult] = await Promise.all([
    checkAdminSession(),
    fetchAdminExpensesServer(initialFilters),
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

  if (expensesResult.status === "error") {
    return <AdminErrorState message={expensesResult.message} />;
  }

  return (
    <ExpensesClient
      currentOwnerId={session.owner.id}
      initialData={expensesResult.data}
      initialFilters={initialFilters}
    />
  );
}
