import { fromNodeHeaders } from "better-auth/node";
import type { RequestHandler } from "express";
import { auth } from "../auth/auth.js";
import { env } from "../config/env.js";
import { prisma } from "../db/prisma.js";
import type { UserRole } from "../generated/prisma/client.js";

export interface AuthenticatedOwner {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  twoFactorEnabled: boolean;
}

const SAFE_HTTP_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);
const SESSION_EXPIRES_IN_MS = 7 * 24 * 60 * 60 * 1000;
const SESSION_UPDATE_AGE_MS = 24 * 60 * 60 * 1000;
const SESSION_REFRESH_REMAINING_THRESHOLD_MS =
  SESSION_EXPIRES_IN_MS - SESSION_UPDATE_AGE_MS;

function isSessionDueForRefresh(expiresAt: Date | string): boolean {
  const expiresMs =
    expiresAt instanceof Date
      ? expiresAt.getTime()
      : new Date(expiresAt).getTime();
  if (!Number.isFinite(expiresMs)) return false;
  return expiresMs - Date.now() <= SESSION_REFRESH_REMAINING_THRESHOLD_MS;
}

function extractRequestOrigin(
  originHeader: string | undefined,
  refererHeader: string | undefined,
): string | null {
  if (originHeader) {
    try {
      return new URL(originHeader).origin;
    } catch {
      return null;
    }
  }

  if (refererHeader) {
    try {
      return new URL(refererHeader).origin;
    } catch {
      return null;
    }
  }

  return null;
}

/**
 * CSRF protection for state-changing admin routes: verifies Origin (or Referer)
 * matches CLIENT_ORIGIN through the Next.js /api proxy.
 */
export const requireTrustedOrigin: RequestHandler = (req, res, next) => {
  if (SAFE_HTTP_METHODS.has(req.method.toUpperCase())) {
    next();
    return;
  }

  const requestOrigin = extractRequestOrigin(
    req.headers.origin,
    req.headers.referer,
  );

  if (!requestOrigin || requestOrigin !== env.CLIENT_ORIGIN) {
    res.status(403).json({
      error: "Forbidden origin",
      code: "CSRF_ORIGIN_MISMATCH",
    });
    return;
  }

  next();
};

/**
 * Blocks POST /api/auth/two-factor/disable for OWNER accounts so Owners
 * cannot disable mandatory two-factor authentication.
 */
export const blockOwnerTwoFactorDisable: RequestHandler = async (
  req,
  res,
  next,
) => {
  try {
    const session = await auth.api.getSession({
      headers: fromNodeHeaders(req.headers),
    });

    if (session) {
      const user = await prisma.user.findUnique({
        where: { id: session.user.id },
        select: { role: true },
      });

      if (user?.role === "OWNER") {
        res.status(403).json({
          error:
            "Two-factor authentication cannot be disabled for Owner accounts",
          code: "TWO_FACTOR_REQUIRED_FOR_OWNER",
        });
        return;
      }
    }

    next();
  } catch (err) {
    next(err);
  }
};

/**
 * Protects all /api/admin/* routes:
 * - Requires a valid Better Auth session
 * - Refuses inactive users immediately (fresh DB lookup)
 * - Requires OWNER role
 * - Requires verified two-factor authentication (twoFactorEnabled === true)
 */
export const requireOwner: RequestHandler = async (req, res, next) => {
  try {
    const disableRefresh = req.query.disableRefresh === "true";
    const { response: session, headers: authHeaders } =
      await auth.api.getSession({
        headers: fromNodeHeaders(req.headers),
        query: disableRefresh ? { disableRefresh: true } : undefined,
        returnHeaders: true,
      });

    for (const cookie of authHeaders.getSetCookie()) {
      res.append("Set-Cookie", cookie);
    }

    if (!session) {
      res.status(401).json({
        error: "Authentication required",
        code: "UNAUTHORIZED",
      });
      return;
    }

    // Better Auth queries PostgreSQL directly (no cookie cache) and returns fresh
    // User fields (role, isActive, twoFactorEnabled) configured in auth.ts.
    const sessionUser = session.user as {
      id: string;
      email: string;
      name: string;
      role?: string;
      isActive?: boolean;
      twoFactorEnabled?: boolean | null;
    };

    if (sessionUser.isActive !== true) {
      res.status(403).json({
        error: "Account is inactive",
        code: "ACCOUNT_INACTIVE",
      });
      return;
    }

    if (sessionUser.role !== "OWNER") {
      res.status(403).json({
        error: "Owner access required",
        code: "FORBIDDEN",
      });
      return;
    }

    if (sessionUser.twoFactorEnabled !== true) {
      res.status(403).json({
        error:
          "Two-factor authentication setup is required before accessing admin",
        code: "TWO_FACTOR_SETUP_REQUIRED",
      });
      return;
    }

    const authenticatedOwner: AuthenticatedOwner = {
      id: sessionUser.id,
      email: sessionUser.email,
      name: sessionUser.name,
      role: "OWNER",
      twoFactorEnabled: true,
    };

    res.locals.owner = authenticatedOwner;
    res.locals.sessionNeedsRefresh = isSessionDueForRefresh(
      session.session.expiresAt,
    );
    next();
  } catch (err) {
    next(err);
  }
};
