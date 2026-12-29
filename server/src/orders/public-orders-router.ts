import express from "express";
import { rateLimit } from "express-rate-limit";
import type { PublicProductsRevalidator } from "../lib/revalidate-client.js";
import { OrderDomainError } from "./order-pricing.js";
import {
  publicCreateOrderSchema,
  publicTrackOrderQuerySchema,
} from "./order-schemas.js";
import { createPublicOrder, trackPublicOrder } from "./order-service.js";

const FIFTEEN_MINUTES_MS = 15 * 60 * 1000;

export interface PublicOrdersRouterOptions {
  checkoutRateLimitMax?: number;
  trackRateLimitMax?: number;
  revalidatePublicProducts?: PublicProductsRevalidator | undefined;
}

export function createPublicOrdersRouter(
  options: PublicOrdersRouterOptions = {},
) {
  const router = express.Router();

  router.use((_req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    next();
  });

  const checkoutLimiter = rateLimit({
    windowMs: FIFTEEN_MINUTES_MS,
    limit: options.checkoutRateLimitMax ?? 10,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: {
      error: "Too many checkout attempts. Please wait a few minutes and try again.",
      code: "RATE_LIMIT_EXCEEDED",
    },
  });

  const trackLimiter = rateLimit({
    windowMs: FIFTEEN_MINUTES_MS,
    limit: options.trackRateLimitMax ?? 15,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: {
      error: "Too many order tracking requests. Please try again later.",
      code: "RATE_LIMIT_EXCEEDED",
    },
  });

  router.post("/", checkoutLimiter, async (req, res, next) => {
    try {
      const headerKey = req.get("idempotency-key")?.trim();
      const rawBody =
        typeof req.body === "object" && req.body !== null && !Array.isArray(req.body)
          ? { ...(req.body as Record<string, unknown>) }
          : {};

      if (headerKey && rawBody.idempotencyKey === undefined) {
        rawBody.idempotencyKey = headerKey;
      }

      const parsed = publicCreateOrderSchema.safeParse(rawBody);
      if (!parsed.success) {
        res.status(400).json({
          error: "Please fix the highlighted checkout fields.",
          code: "VALIDATION_ERROR",
          details: parsed.error.flatten(),
        });
        return;
      }

      const result = await createPublicOrder(parsed.data, {
        revalidatePublicProducts: options.revalidatePublicProducts,
      });

      res.status(result.replayed ? 200 : 201).json(result);
    } catch (err) {
      if (err instanceof OrderDomainError) {
        res.status(err.status).json({
          error: err.message,
          code: err.code,
          ...(err.details ? { details: err.details } : {}),
        });
        return;
      }
      next(err);
    }
  });

  router.get("/track", trackLimiter, async (req, res, next) => {
    try {
      const parsed = publicTrackOrderQuerySchema.safeParse({
        orderNumber:
          typeof req.query.orderNumber === "string"
            ? req.query.orderNumber
            : "",
        phone: typeof req.query.phone === "string" ? req.query.phone : "",
      });

      if (!parsed.success) {
        res.status(400).json({
          error: "Enter a valid order number and 11-digit Bangladesh phone number.",
          code: "VALIDATION_ERROR",
          details: parsed.error.flatten().fieldErrors,
        });
        return;
      }

      const result = await trackPublicOrder(parsed.data);
      res.status(200).json(result);
    } catch (err) {
      if (err instanceof OrderDomainError) {
        res.status(err.status).json({
          error: err.message,
          code: err.code,
        });
        return;
      }
      next(err);
    }
  });

  return router;
}
