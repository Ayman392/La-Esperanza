import AdminErrorState from "@/components/admin/admin-error-state";
import AdminPageHeader from "@/components/admin/admin-page-header";
import CustomerDetailClient from "@/components/admin/customers/customer-detail-client";
import { checkAdminSession } from "@/lib/admin-auth";
import { fetchAdminCustomerDetailServer } from "@/lib/admin-customers-api";
import { ArrowLeft } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Customer Details | LA ESPERANZA Admin",
};

interface AdminCustomerDetailPageProps {
  params: Promise<{ id: string }>;
}

export default async function AdminCustomerDetailPage({
  params,
}: AdminCustomerDetailPageProps) {
  const { id } = await params;

  const [session, detailResult] = await Promise.all([
    checkAdminSession(),
    fetchAdminCustomerDetailServer(id),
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

  if (detailResult.status === "not-found") {
    return (
      <>
        <AdminPageHeader
          actions={
            <Link className="gd-secondary" href="/admin/customers">
              <ArrowLeft aria-hidden="true" />
              All customers
            </Link>
          }
          description="This customer profile could not be found."
          title="Customer not found"
        />
        <section className="gd-panel">
          <p className="gd-empty">
            No customer record exists with that ID. Return to the customer
            directory to search by name or phone.
          </p>
        </section>
      </>
    );
  }

  if (detailResult.status === "error") {
    return <AdminErrorState message={detailResult.message} />;
  }

  return <CustomerDetailClient initialCustomer={detailResult.customer} />;
}
