import express from "express";
import { rateLimit } from "express-rate-limit";
import {
  publicListProductsQuerySchema,
  publicProductSlugSchema,
} from "./public-products-schemas.js";
import {
  getPublicProductBySlug,
  listPublicProducts,
} from "./public-products-service.js";

export interface PublicProductsRouterOptions {
  /**
   * Generous default (300/min per IP) so server-side calls from Next.js
   * sharing one IP never block normal traffic, while still guarding against floods.
   */
  rateLimitMax?: number;
  rateLimitWindowMs?: number;
}

const ONE_MINUTE_MS = 60 * 1000;
const DEFAULT_PUBLIC_PRODUCTS_LIMIT = 300;
const PUBLIC_CACHE_HEADER = "public, max-age=60, stale-while-revalidate=300";

export function createPublicProductsRouter(
  options: PublicProductsRouterOptions = {},
) {
  const router = express.Router();

  const publicProductsRateLimiter = rateLimit({
    windowMs: options.rateLimitWindowMs ?? ONE_MINUTE_MS,
    limit: options.rateLimitMax ?? DEFAULT_PUBLIC_PRODUCTS_LIMIT,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: {
      error: "Too many requests. Please try again shortly.",
      code: "RATE_LIMIT_EXCEEDED",
    },
  });

  router.use(publicProductsRateLimiter);

  router.get("/", async (req, res, next) => {
    try {
      const parsed = publicListProductsQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        res.status(400).json({
          error: "Invalid query parameters",
          details: parsed.error.flatten().fieldErrors,
        });
        return;
      }

      const result = await listPublicProducts(parsed.data);
      res.setHeader("Cache-Control", PUBLIC_CACHE_HEADER);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.get("/:slug", async (req, res, next) => {
    try {
      const parsed = publicProductSlugSchema.safeParse(req.params.slug);
      if (!parsed.success) {
        res.status(400).json({ error: "Invalid product slug" });
        return;
      }

      const product = await getPublicProductBySlug(parsed.data);
      if (!product) {
        res.status(404).json({ error: "Product not found" });
        return;
      }

      res.setHeader("Cache-Control", PUBLIC_CACHE_HEADER);
      res.status(200).json({ product });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
