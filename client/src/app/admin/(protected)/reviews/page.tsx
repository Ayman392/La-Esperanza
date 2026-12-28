import type { Metadata } from "next";
import { redirect } from "next/navigation";
import AdminErrorState from "@/components/admin/admin-error-state";
import ReviewsClient from "@/components/admin/reviews/reviews-client";
import { checkAdminSession } from "@/lib/admin-auth";
import { fetchAdminReviewsServer } from "@/lib/admin-reviews-api";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Reviews | LA ESPERANZA Admin",
};

export default async function AdminReviewsPage() {
  const [session, result] = await Promise.all([
    checkAdminSession(),
    fetchAdminReviewsServer(),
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

  return <ReviewsClient initialData={result.data} />;
}
