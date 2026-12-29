import { cookies } from "next/headers";
import type {
  AdminExpensesFilterState,
  AdminExpensesListResponse,
} from "./admin-expenses-types";

const API_SERVER_URL = (
  process.env.API_SERVER_URL ?? "http://localhost:4000"
).replace(/\/$/, "");

async function getCookieHeader(): Promise<string> {
  const cookieStore = await cookies();
  return cookieStore.toString();
}

export async function fetchAdminExpensesServer(
  filters: AdminExpensesFilterState,
): Promise<
  | { status: "ok"; data: AdminExpensesListResponse }
  | { status: "error"; message: string }
> {
  const cookieHeader = await getCookieHeader();
  try {
    const params = new URLSearchParams({
      disableRefresh: "true",
      page: String(filters.page),
      pageSize: "20",
      category: filters.category,
      paidByType: filters.paidByType,
      paidByUserId: filters.paidByUserId,
      sort: filters.sort,
    });
    if (filters.q.trim()) params.set("q", filters.q.trim());
    if (filters.from) params.set("from", filters.from);
    if (filters.to) params.set("to", filters.to);

    const res = await fetch(
      `${API_SERVER_URL}/api/admin/expenses?${params.toString()}`,
      {
        method: "GET",
        headers: cookieHeader ? { Cookie: cookieHeader } : {},
        cache: "no-store",
      },
    );

    if (!res.ok) {
      return {
        status: "error",
        message: "Could not load expenses from the server.",
      };
    }

    const data = (await res.json()) as AdminExpensesListResponse;
    return { status: "ok", data };
  } catch {
    return {
      status: "error",
      message: "Could not reach the server to load expenses.",
    };
  }
}
