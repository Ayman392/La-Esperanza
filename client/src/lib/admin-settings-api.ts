import { cookies } from "next/headers";
import type { AdminStoreSettingsResponse } from "./admin-settings-types";

const API_SERVER_URL = (
  process.env.API_SERVER_URL ?? "http://localhost:4000"
).replace(/\/$/, "");

export async function fetchAdminSettingsServer(): Promise<
  | { status: "ok"; data: AdminStoreSettingsResponse }
  | { status: "error"; message: string }
> {
  const cookieStore = await cookies();
  const cookieHeader = cookieStore.toString();

  try {
    const res = await fetch(
      `${API_SERVER_URL}/api/admin/settings?disableRefresh=true`,
      {
        method: "GET",
        headers: cookieHeader ? { Cookie: cookieHeader } : {},
        cache: "no-store",
      },
    );

    if (!res.ok) {
      return {
        status: "error",
        message: "Could not load store settings from the server.",
      };
    }

    const data = (await res.json()) as AdminStoreSettingsResponse;
    return { status: "ok", data };
  } catch {
    return {
      status: "error",
      message: "Could not reach the server to load store settings.",
    };
  }
}
