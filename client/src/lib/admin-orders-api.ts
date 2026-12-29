import { cookies } from "next/headers";
import type {
  AdminOrderDetail,
  AdminOrdersFilterState,
  AdminOrdersListResponse,
  AdminOrdersMetaResponse,
} from "./admin-orders-types";

const API_SERVER_URL = (
  process.env.API_SERVER_URL ?? "http://localhost:4000"
).replace(/\/$/, "");

async function getCookieHeader(): Promise<string> {
  const cookieStore = await cookies();
  return cookieStore.toString();
}

export async function fetchAdminOrdersServer(
  filters: AdminOrdersFilterState,
): Promise<
  | { status: "ok"; data: AdminOrdersListResponse }
  | { status: "error"; message: string }
> {
  const cookieHeader = await getCookieHeader();
  try {
    const params = new URLSearchParams({
      disableRefresh: "true",
      page: String(filters.page),
      pageSize: "20",
      status: filters.status,
      paymentStatus: filters.paymentStatus,
      channel: filters.channel,
      deliveryArea: filters.deliveryArea,
    });
    if (filters.q.trim()) {
      params.set("q", filters.q.trim());
    }

    const res = await fetch(
      `${API_SERVER_URL}/api/admin/orders?${params.toString()}`,
      {
        method: "GET",
        headers: cookieHeader ? { Cookie: cookieHeader } : {},
        cache: "no-store",
      },
    );
    if (!res.ok) {
      return {
        status: "error",
        message: "Could not load orders from the server.",
      };
    }
    const data = (await res.json()) as AdminOrdersListResponse;
    return { status: "ok", data };
  } catch {
    return {
      status: "error",
      message: "Could not reach the server to load orders.",
    };
  }
}

export async function fetchAdminOrderDetailServer(orderId: string): Promise<
  | { status: "ok"; order: AdminOrderDetail }
  | { status: "not-found" }
  | { status: "error"; message: string }
> {
  const cookieHeader = await getCookieHeader();
  try {
    const res = await fetch(
      `${API_SERVER_URL}/api/admin/orders/${encodeURIComponent(orderId)}?disableRefresh=true`,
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
        message: "Could not load order details from the server.",
      };
    }
    const payload = (await res.json()) as { order: AdminOrderDetail };
    return { status: "ok", order: payload.order };
  } catch {
    return {
      status: "error",
      message: "Could not reach the server to load order details.",
    };
  }
}

export async function fetchAdminOrdersMetaServer(): Promise<
  | { status: "ok"; meta: AdminOrdersMetaResponse }
  | { status: "error"; message: string }
> {
  const cookieHeader = await getCookieHeader();
  try {
    const res = await fetch(
      `${API_SERVER_URL}/api/admin/orders/meta?disableRefresh=true`,
      {
        method: "GET",
        headers: cookieHeader ? { Cookie: cookieHeader } : {},
        cache: "no-store",
      },
    );
    if (!res.ok) {
      return {
        status: "error",
        message: "Could not load order form catalog and partners.",
      };
    }
    const meta = (await res.json()) as AdminOrdersMetaResponse;
    return { status: "ok", meta };
  } catch {
    return {
      status: "error",
      message: "Could not reach the server to load order form options.",
    };
  }
}
