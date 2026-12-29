import { toNodeHandler } from "better-auth/node";
import express, {
  type ErrorRequestHandler,
  type RequestHandler,
} from "express";
import helmet from "helmet";
import { auth } from "./auth/auth.js";
import { env } from "./config/env.js";
import type { PublicProductsRevalidator } from "./lib/revalidate-client.js";
import {
  blockOwnerTwoFactorDisable,
  requireOwner,
  requireTrustedOrigin,
  type AuthenticatedOwner,
} from "./middleware/auth.js";
import { createAuthRateLimiters } from "./middleware/rate-limit.js";
import { createAdminCustomersRouter } from "./customers/admin-customers-router.js";
import { createAdminExpensesRouter } from "./expenses/admin-expenses-router.js";
import { createAdminOrdersRouter } from "./orders/admin-orders-router.js";
import { createAdminOverviewRouter } from "./overview/admin-overview-router.js";
import { createPublicOrdersRouter } from "./orders/public-orders-router.js";
import { createAdminProductsRouter } from "./products/admin-products-router.js";
import type { PhotoUploader } from "./products/product-storage.js";
import { createPublicProductsRouter } from "./products/public-products-router.js";
import { createAdminReviewsRouter } from "./reviews/admin-reviews-router.js";
import { createPublicReviewsRouter } from "./reviews/public-reviews-router.js";
import { createAdminSettingsRouter } from "./settings/admin-settings-router.js";
import { createPublicCheckoutSettingsRouter } from "./settings/public-checkout-settings-router.js";
import { createPublicDeliveryRouter } from "./settings/public-delivery-router.js";
import { createAdminStockRouter } from "./stock/admin-stock-router.js";

export interface CreateAppOptions {
  trustProxyHops?: number;
  photoUploader?: PhotoUploader;
  publicProductsRateLimitMax?: number;
  publicDeliveryRateLimitMax?: number;
  publicCheckoutSettingsRateLimitMax?: number;
  publicReviewsRateLimitMax?: number;
  publicCheckoutRateLimitMax?: number;
  publicTrackRateLimitMax?: number;
  revalidatePublicProducts?: PublicProductsRevalidator;
}

function createClientIpSanitizer(trustProxyHops: number): RequestHandler {
  return (req, _res, next) => {
    // Express resolves req.ip using app.get("trust proxy") (trustProxyHops).
    // Always overwrite x-internal-client-ip so clients cannot spoof Better Auth's IP tracking.
    const verifiedIp = req.ip ?? req.socket.remoteAddress ?? "";
    req.headers["x-internal-client-ip"] = verifiedIp;

    if (trustProxyHops === 0) {
      delete req.headers["x-forwarded-for"];
      delete req.headers["x-real-ip"];
      delete req.headers["cf-connecting-ip"];
      delete req.headers["true-client-ip"];
      delete req.headers["forwarded"];
    }

    next();
  };
}

/**
 * Parses JSON strictly for POST /api/auth/sign-in/email so the per-email rate
 * limiter can inspect the normalized email, then drops content-length so
 * better-call cleanly reconstructs the request body stream for Better Auth.
 */
const parseLoginJsonBody: RequestHandler = (req, res, next) => {
  express.json({ limit: "16kb" })(req, res, (err) => {
    if (err) {
      next(err);
      return;
    }
    if (
      typeof req.body === "object" &&
      req.body !== null &&
      "email" in req.body &&
      typeof (req.body as { email?: unknown }).email === "string"
    ) {
      (req.body as { email: string }).email = (
        req.body as { email: string }
      ).email
        .trim()
        .toLowerCase();
    }
    delete req.headers["content-length"];
    next();
  });
};

export function createApp(options: CreateAppOptions = {}) {
  const app = express();
  const trustProxyHops = options.trustProxyHops ?? env.TRUST_PROXY_HOPS;

  app.disable("x-powered-by");
  app.set("trust proxy", trustProxyHops);

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'none'"],
          baseUri: ["'none'"],
          formAction: ["'none'"],
          frameAncestors: ["'none'"],
        },
      },
    }),
  );

  const { loginIpRateLimiter, loginEmailRateLimiter, twoFactorRateLimiter } =
    createAuthRateLimiters();

  // Mount IP sanitization, CSRF origin check, rate limiters, and Better Auth
  // BEFORE global express.json() so non-login auth routes stream raw bodies cleanly.
  app.use("/api/auth", createClientIpSanitizer(trustProxyHops), requireTrustedOrigin);
  app.post("/api/auth/two-factor/disable", blockOwnerTwoFactorDisable);
  app.post(
    "/api/auth/sign-in/email",
    loginIpRateLimiter,
    parseLoginJsonBody,
    loginEmailRateLimiter,
  );
  app.post("/api/auth/two-factor/*splat", twoFactorRateLimiter);
  app.all("/api/auth/*splat", toNodeHandler(auth));

  app.use(express.json({ limit: "100kb" }));

  app.get("/api/health", (_req, res) => {
    res.status(200).json({
      status: "ok",
      service: "la-esperanza-api",
      timestamp: new Date().toISOString(),
    });
  });

  app.use(
    "/api/products",
    createPublicProductsRouter({
      ...(options.publicProductsRateLimitMax !== undefined
        ? { rateLimitMax: options.publicProductsRateLimitMax }
        : {}),
    }),
  );

  app.use(
    "/api/settings/delivery",
    createPublicDeliveryRouter({
      ...(options.publicDeliveryRateLimitMax !== undefined
        ? { rateLimitMax: options.publicDeliveryRateLimitMax }
        : {}),
    }),
  );

  app.use(
    "/api/settings/checkout",
    createPublicCheckoutSettingsRouter({
      ...(options.publicCheckoutSettingsRateLimitMax !== undefined
        ? { rateLimitMax: options.publicCheckoutSettingsRateLimitMax }
        : {}),
    }),
  );

  app.use(
    "/api/reviews",
    createPublicReviewsRouter({
      ...(options.publicReviewsRateLimitMax !== undefined
        ? { rateLimitMax: options.publicReviewsRateLimitMax }
        : {}),
    }),
  );

  app.use(
    "/api/orders",
    createClientIpSanitizer(trustProxyHops),
    createPublicOrdersRouter({
      ...(options.publicCheckoutRateLimitMax !== undefined
        ? { checkoutRateLimitMax: options.publicCheckoutRateLimitMax }
        : {}),
      ...(options.publicTrackRateLimitMax !== undefined
        ? { trackRateLimitMax: options.publicTrackRateLimitMax }
        : {}),
      revalidatePublicProducts: options.revalidatePublicProducts,
    }),
  );

  app.use("/api/admin", (_req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    next();
  });
  app.use("/api/admin", requireTrustedOrigin, requireOwner);

  app.get("/api/admin/me", (_req, res) => {
    const owner = res.locals.owner as AuthenticatedOwner;
    const sessionNeedsRefresh = res.locals.sessionNeedsRefresh === true;
    res.status(200).json({ user: owner, sessionNeedsRefresh });
  });

  app.use("/api/admin/overview", createAdminOverviewRouter());
  app.use(
    "/api/admin/products",
    createAdminProductsRouter({ photoUploader: options.photoUploader }),
  );
  app.use("/api/admin/stock", createAdminStockRouter());
  app.use("/api/admin/reviews", createAdminReviewsRouter());
  app.use(
    "/api/admin/orders",
    createAdminOrdersRouter({
      revalidatePublicProducts: options.revalidatePublicProducts,
    }),
  );
  app.use("/api/admin/customers", createAdminCustomersRouter());
  app.use("/api/admin/expenses", createAdminExpensesRouter());
  app.use(
    "/api/admin/settings",
    createAdminSettingsRouter({
      revalidatePublicProducts: options.revalidatePublicProducts,
    }),
  );

  app.use((_req, res) => {
    res.status(404).json({ error: "Not found" });
  });

  const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
    const statusCode =
      typeof err === "object" &&
      err !== null &&
      "status" in err &&
      typeof err.status === "number"
        ? err.status
        : 500;

    if (env.NODE_ENV !== "production" && err instanceof Error) {
      console.error("Unhandled server error:", err.message);
    }

    res.status(statusCode).json({
      error: statusCode >= 500 ? "Internal server error" : "Bad request",
    });
  };

  app.use(errorHandler);

  return app;
}
