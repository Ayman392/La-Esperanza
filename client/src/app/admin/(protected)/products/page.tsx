import AdminErrorState from "@/components/admin/admin-error-state";
import ProductsListClient from "@/components/admin/products/products-list-client";
import { checkAdminSession } from "@/lib/admin-auth";
import { fetchAdminProductsServer } from "@/lib/admin-products-api";
import type { Metadata } from "next";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Products | LA ESPERANZA Admin",
};

export default async function AdminProductsPage() {
  const [session, result] = await Promise.all([
    checkAdminSession(),
    fetchAdminProductsServer(),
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

  if (result.status === "error") {
    return <AdminErrorState message={result.message} />;
  }

  return <ProductsListClient initialData={result.data} />;
}
