import AdminErrorState from "@/components/admin/admin-error-state";
import ProductFormClient from "@/components/admin/products/product-form-client";
import { checkAdminSession } from "@/lib/admin-auth";
import { fetchAdminProductDefaultsServer } from "@/lib/admin-products-api";
import type { Metadata } from "next";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Add Perfume | LA ESPERANZA Admin",
};

export default async function AdminNewProductPage() {
  const [session, result] = await Promise.all([
    checkAdminSession(),
    fetchAdminProductDefaultsServer(),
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

  return <ProductFormClient defaults={result.defaults} mode="create" />;
}
