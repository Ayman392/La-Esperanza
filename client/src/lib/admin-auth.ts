import { cookies } from "next/headers";
import { cache } from "react";

export interface AdminOwner {
  id: string;
  email: string;
  name: string;
  role: string;
  twoFactorEnabled: boolean;
}

export type AdminSessionResult =
  | { status: "ok"; owner: AdminOwner; sessionNeedsRefresh: boolean }
  | { status: "unauthenticated" }
  | { status: "needs-2fa-setup" }
  | { status: "forbidden" }
  | { status: "error"; message: string };

interface AdminMePayload {
  code?: string;
  user?: AdminOwner;
  sessionNeedsRefresh?: boolean;
}

const API_SERVER_URL = (
  process.env.API_SERVER_URL ?? "http://localhost:4000"
).replace(/\/$/, "");

/**
 * Verifies the Owner session on the server via our Express API (/api/admin/me).
 * - Never logs the cookie; sends it strictly to our own API_SERVER_URL.
 * - Uses disableRefresh=true so read-only RSC checks do not consume the 24h
 *   sliding refresh window without delivering Set-Cookie to the browser.
 *   Browser-side AdminShell calls /api/admin/me through /api to receive refreshes.
 * - Wrapped in React cache() to deduplicate layout + page checks in one request.
 */
export const checkAdminSession = cache(
  async (): Promise<AdminSessionResult> => {
    const cookieStore = await cookies();
    const cookieHeader = cookieStore.toString();

    try {
      const response = await fetch(
        `${API_SERVER_URL}/api/admin/me?disableRefresh=true`,
        {
          method: "GET",
          headers: cookieHeader ? { Cookie: cookieHeader } : {},
          cache: "no-store",
        },
      );

      if (response.status >= 500) {
        return {
          status: "error",
          message:
            "The admin server returned an error. Your session was not cleared—please try again.",
        };
      }

      if (response.status === 401) {
        return { status: "unauthenticated" };
      }

      let payload: AdminMePayload | null = null;
      try {
        payload = (await response.json()) as AdminMePayload;
      } catch {
        payload = null;
      }

      if (response.status === 403) {
        if (payload?.code === "TWO_FACTOR_SETUP_REQUIRED") {
          return { status: "needs-2fa-setup" };
        }
        return { status: "forbidden" };
      }

      if (response.ok && payload?.user) {
        return {
          status: "ok",
          owner: payload.user,
          sessionNeedsRefresh: payload.sessionNeedsRefresh === true,
        };
      }

      return {
        status: "error",
        message: "Received an unexpected response from the admin server.",
      };
    } catch {
      return {
        status: "error",
        message:
          "Could not reach the admin server. Check that the API is running and try again.",
      };
    }
  },
);
