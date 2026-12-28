import express from "express";
import { rateLimit } from "express-rate-limit";
import { listPublicReviews } from "./review-service.js";

export interface PublicReviewsRouterOptions {
  /**
   * Generous default (300/min per IP) so Next.js server-side calls sharing
   * one IP never block normal traffic, while still guarding against floods.
   */
  rateLimitMax?: number;
  rateLimitWindowMs?: number;
}

const ONE_MINUTE_MS = 60 * 1000;
const DEFAULT_PUBLIC_REVIEWS_LIMIT = 300;
const PUBLIC_CACHE_HEADER = "public, max-age=60, stale-while-revalidate=300";

export function createPublicReviewsRouter(
  options: PublicReviewsRouterOptions = {},
) {
  const router = express.Router();

  const reviewsRateLimiter = rateLimit({
    windowMs: options.rateLimitWindowMs ?? ONE_MINUTE_MS,
    limit: options.rateLimitMax ?? DEFAULT_PUBLIC_REVIEWS_LIMIT,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: {
      error: "Too many requests. Please try again shortly.",
      code: "RATE_LIMIT_EXCEEDED",
    },
  });

  router.use(reviewsRateLimiter);

  router.get("/", async (_req, res, next) => {
    try {
      const items = await listPublicReviews();
      res.setHeader("Cache-Control", PUBLIC_CACHE_HEADER);
      res.status(200).json({ items });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
