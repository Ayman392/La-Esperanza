import { cookies } from "next/headers";
import type {
  AdminOverviewRange,
  AdminOverviewResponse,
} from "./admin-overview-types";

const API_SERVER_URL = (
  process.env.API_SERVER_URL ?? "http://localhost:4000"
).replace(/\/$/, "");

async function getCookieHeader(): Promise<string> {
  const cookieStore = await cookies();
  return cookieStore.toString();
}

export async function fetchAdminOverviewServer(
  range: AdminOverviewRange,
): Promise<
  | { status: "ok"; data: AdminOverviewResponse }
  | { status: "error"; message: string }
> {
  const cookieHeader = await getCookieHeader();
  try {
    const params = new URLSearchParams({
      range,
      disableRefresh: "true",
    });

    const res = await fetch(
      `${API_SERVER_URL}/api/admin/overview?${params.toString()}`,
      {
        method: "GET",
        headers: cookieHeader ? { Cookie: cookieHeader } : {},
        cache: "no-store",
      },
    );

    if (!res.ok) {
      return {
        status: "error",
        message: "Could not load dashboard overview from the server.",
      };
    }

    const data = (await res.json()) as AdminOverviewResponse;
    return { status: "ok", data };
  } catch {
    return {
      status: "error",
      message: "Could not reach the server to load dashboard overview.",
    };
  }
}
