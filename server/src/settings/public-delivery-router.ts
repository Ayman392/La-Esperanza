import express from "express";
import { rateLimit } from "express-rate-limit";
import { getPublicDeliverySettings } from "./public-delivery-service.js";

export interface PublicDeliveryRouterOptions {
  /**
   * Generous default (300/min per IP) so Next.js server-side calls sharing
   * one IP never block normal traffic, while still protecting against floods.
   */
  rateLimitMax?: number;
  rateLimitWindowMs?: number;
}

const ONE_MINUTE_MS = 60 * 1000;
const DEFAULT_PUBLIC_SETTINGS_LIMIT = 300;
const PUBLIC_CACHE_HEADER = "public, max-age=60, stale-while-revalidate=300";

export function createPublicDeliveryRouter(
  options: PublicDeliveryRouterOptions = {},
) {
  const router = express.Router();

  const deliveryRateLimiter = rateLimit({
    windowMs: options.rateLimitWindowMs ?? ONE_MINUTE_MS,
    limit: options.rateLimitMax ?? DEFAULT_PUBLIC_SETTINGS_LIMIT,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: {
      error: "Too many requests. Please try again shortly.",
      code: "RATE_LIMIT_EXCEEDED",
    },
  });

  router.use(deliveryRateLimiter);

  router.get("/", async (_req, res, next) => {
    try {
      const delivery = await getPublicDeliverySettings();
      res.setHeader("Cache-Control", PUBLIC_CACHE_HEADER);
      res.status(200).json({ delivery });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
