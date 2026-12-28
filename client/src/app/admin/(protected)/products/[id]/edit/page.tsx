import AdminEmptyPanel from "@/components/admin/admin-empty-panel";
import AdminErrorState from "@/components/admin/admin-error-state";
import AdminPageHeader from "@/components/admin/admin-page-header";
import ProductFormClient from "@/components/admin/products/product-form-client";
import { checkAdminSession } from "@/lib/admin-auth";
import { fetchAdminProductByIdServer } from "@/lib/admin-products-api";
import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Edit Perfume | LA ESPERANZA Admin",
};

export default async function AdminEditProductPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const [session, result] = await Promise.all([
    checkAdminSession(),
    fetchAdminProductByIdServer(id),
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

  if (result.status === "not-found") {
    return (
      <>
        <AdminPageHeader
          actions={
            <Link className="gd-secondary" href="/admin/products">
              <ArrowLeft aria-hidden="true" />
              Back to products
            </Link>
          }
          description="This perfume could not be found."
          title="Perfume not found"
        />
        <AdminEmptyPanel
          message="Check the link or return to the Products list."
          subtitle="404"
          title="No matching perfume"
        />
      </>
    );
  }

  return (
    <ProductFormClient
      defaults={result.defaults}
      mode="edit"
      product={result.product}
    />
  );
}
