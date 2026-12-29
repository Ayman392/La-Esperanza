import { cookies } from "next/headers";
import type {
  AdminCustomerDetail,
  AdminCustomersFilterState,
  AdminCustomersListResponse,
} from "./admin-customers-types";

const API_SERVER_URL = (
  process.env.API_SERVER_URL ?? "http://localhost:4000"
).replace(/\/$/, "");

async function getCookieHeader(): Promise<string> {
  const cookieStore = await cookies();
  return cookieStore.toString();
}

export async function fetchAdminCustomersServer(
  filters: AdminCustomersFilterState,
): Promise<
  | { status: "ok"; data: AdminCustomersListResponse }
  | { status: "error"; message: string }
> {
  const cookieHeader = await getCookieHeader();
  try {
    const params = new URLSearchParams({
      disableRefresh: "true",
      page: String(filters.page),
      pageSize: "20",
      filter: filters.filter,
      area: filters.area,
      sort: filters.sort,
    });
    if (filters.q.trim()) {
      params.set("q", filters.q.trim());
    }

    const res = await fetch(
      `${API_SERVER_URL}/api/admin/customers?${params.toString()}`,
      {
        method: "GET",
        headers: cookieHeader ? { Cookie: cookieHeader } : {},
        cache: "no-store",
      },
    );

    if (!res.ok) {
      return {
        status: "error",
        message: "Could not load customers from the server.",
      };
    }

    const data = (await res.json()) as AdminCustomersListResponse;
    return { status: "ok", data };
  } catch {
    return {
      status: "error",
      message: "Could not reach the server to load customers.",
    };
  }
}

export async function fetchAdminCustomerDetailServer(
  customerId: string,
): Promise<
  | { status: "ok"; customer: AdminCustomerDetail }
  | { status: "not-found" }
  | { status: "error"; message: string }
> {
  const cookieHeader = await getCookieHeader();
  try {
    const res = await fetch(
      `${API_SERVER_URL}/api/admin/customers/${encodeURIComponent(customerId)}?disableRefresh=true`,
      {
        method: "GET",
        headers: cookieHeader ? { Cookie: cookieHeader } : {},
        cache: "no-store",
      },
    );

    if (res.status === 404) {
      return { status: "not-found" };
    }

    if (!res.ok) {
      return {
        status: "error",
        message: "Could not load customer details from the server.",
      };
    }

    const payload = (await res.json()) as { customer: AdminCustomerDetail };
    return { status: "ok", customer: payload.customer };
  } catch {
    return {
      status: "error",
      message: "Could not reach the server to load customer details.",
    };
  }
}
