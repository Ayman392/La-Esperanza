import express from "express";
import { rateLimit } from "express-rate-limit";
import { getPublicCheckoutSettings } from "./admin-settings-service.js";

export interface PublicCheckoutSettingsRouterOptions {
  /**
   * Generous default (300/min per IP) so Next.js server-side calls sharing
   * one IP never block normal checkout loads, while protecting against floods.
   */
  rateLimitMax?: number;
  rateLimitWindowMs?: number;
}

const ONE_MINUTE_MS = 60 * 1000;
const DEFAULT_PUBLIC_CHECKOUT_SETTINGS_LIMIT = 300;

export function createPublicCheckoutSettingsRouter(
  options: PublicCheckoutSettingsRouterOptions = {},
) {
  const router = express.Router();

  const limiter = rateLimit({
    windowMs: options.rateLimitWindowMs ?? ONE_MINUTE_MS,
    limit: options.rateLimitMax ?? DEFAULT_PUBLIC_CHECKOUT_SETTINGS_LIMIT,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: {
      error: "Too many requests. Please try again shortly.",
      code: "RATE_LIMIT_EXCEEDED",
    },
  });

  router.use(limiter);

  router.get("/", async (_req, res, next) => {
    try {
      const checkout = await getPublicCheckoutSettings();
      res.setHeader("Cache-Control", "no-store");
      res.status(200).json({ checkout });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
