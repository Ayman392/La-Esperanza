import express from "express";
import type { PublicProductsRevalidator } from "../lib/revalidate-client.js";
import type { AuthenticatedOwner } from "../middleware/auth.js";
import { OrderDomainError } from "./order-pricing.js";
import {
  adminCreateOrderSchema,
  adminListOrdersQuerySchema,
  adminRecordPaymentSchema,
  adminReturnInspectSchema,
  adminUpdateOrderNotesSchema,
  adminUpdateOrderStatusSchema,
  settlePaymentSchema,
  verifyPaymentSchema,
} from "./order-schemas.js";
import {
  createAdminOrder,
  getAdminOrderById,
  getAdminOrdersMeta,
  inspectReturnedOrder,
  listAdminOrders,
  recordAdminOrderPayment,
  settleAdminOrderPayment,
  updateAdminOrderNotes,
  updateAdminOrderStatus,
  verifyAdminOrderPayment,
} from "./order-service.js";

export interface AdminOrdersRouterOptions {
  revalidatePublicProducts?: PublicProductsRevalidator | undefined;
}

function parseIdParam(raw: unknown): string | null {
  const value = String(raw ?? "").trim();
  if (!value || value.length > 64) return null;
  return value;
}

function handleDomainError(
  err: unknown,
  res: express.Response,
  next: express.NextFunction,
) {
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

export function createAdminOrdersRouter(
  options: AdminOrdersRouterOptions = {},
) {
  const router = express.Router();

  router.get("/", async (req, res, next) => {
    try {
      const parsed = adminListOrdersQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        res.status(400).json({
          error: "Invalid order filter parameters.",
          code: "VALIDATION_ERROR",
          details: parsed.error.flatten().fieldErrors,
        });
        return;
      }

      const data = await listAdminOrders(parsed.data);
      res.status(200).json(data);
    } catch (err) {
      handleDomainError(err, res, next);
    }
  });

  // IMPORTANT: Registered BEFORE GET /:id so "/meta" is never matched as an :id param.
  router.get("/meta", async (_req, res, next) => {
    try {
      const meta = await getAdminOrdersMeta();
      res.status(200).json(meta);
    } catch (err) {
      handleDomainError(err, res, next);
    }
  });

  router.get("/:id", async (req, res, next) => {
    try {
      const id = parseIdParam(req.params.id);
      if (!id) {
        res
          .status(400)
          .json({ error: "Invalid order ID.", code: "VALIDATION_ERROR" });
        return;
      }

      const order = await getAdminOrderById(id);
      res.status(200).json({ order });
    } catch (err) {
      handleDomainError(err, res, next);
    }
  });

  router.post("/", async (req, res, next) => {
    try {
      const headerKey = req.get("idempotency-key")?.trim();
      const rawBody =
        typeof req.body === "object" && req.body !== null && !Array.isArray(req.body)
          ? { ...(req.body as Record<string, unknown>) }
          : {};

      if (headerKey && rawBody.idempotencyKey === undefined) {
        rawBody.idempotencyKey = headerKey;
      }

      const parsed = adminCreateOrderSchema.safeParse(rawBody);
      if (!parsed.success) {
        res.status(400).json({
          error: "Please fix the highlighted order fields.",
          code: "VALIDATION_ERROR",
          details: parsed.error.flatten(),
        });
        return;
      }

      const owner = res.locals.owner as AuthenticatedOwner;
      const result = await createAdminOrder(parsed.data, owner.id, {
        revalidatePublicProducts: options.revalidatePublicProducts,
      });

      res.status(result.replayed ? 200 : 201).json(result);
    } catch (err) {
      handleDomainError(err, res, next);
    }
  });

  router.patch("/:id/status", async (req, res, next) => {
    try {
      const id = parseIdParam(req.params.id);
      if (!id) {
        res
          .status(400)
          .json({ error: "Invalid order ID.", code: "VALIDATION_ERROR" });
        return;
      }

      const parsed = adminUpdateOrderStatusSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: "Invalid status update payload.",
          code: "VALIDATION_ERROR",
          details: parsed.error.flatten(),
        });
        return;
      }

      const owner = res.locals.owner as AuthenticatedOwner;
      const result = await updateAdminOrderStatus(id, parsed.data, owner.id, {
        revalidatePublicProducts: options.revalidatePublicProducts,
      });

      res.status(200).json(result);
    } catch (err) {
      handleDomainError(err, res, next);
    }
  });

  router.post("/:id/return-inspect", async (req, res, next) => {
    try {
      const id = parseIdParam(req.params.id);
      if (!id) {
        res
          .status(400)
          .json({ error: "Invalid order ID.", code: "VALIDATION_ERROR" });
        return;
      }

      const parsed = adminReturnInspectSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: "Invalid return inspection payload.",
          code: "VALIDATION_ERROR",
          details: parsed.error.flatten(),
        });
        return;
      }

      const owner = res.locals.owner as AuthenticatedOwner;
      const result = await inspectReturnedOrder(id, parsed.data, owner.id, {
        revalidatePublicProducts: options.revalidatePublicProducts,
      });

      res.status(200).json(result);
    } catch (err) {
      handleDomainError(err, res, next);
    }
  });

  router.post("/:id/payments", async (req, res, next) => {
    try {
      const id = parseIdParam(req.params.id);
      if (!id) {
        res
          .status(400)
          .json({ error: "Invalid order ID.", code: "VALIDATION_ERROR" });
        return;
      }

      const parsed = adminRecordPaymentSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: "Invalid payment details.",
          code: "VALIDATION_ERROR",
          details: parsed.error.flatten(),
        });
        return;
      }

      const owner = res.locals.owner as AuthenticatedOwner;
      const result = await recordAdminOrderPayment(id, parsed.data, owner.id);
      res.status(201).json(result);
    } catch (err) {
      handleDomainError(err, res, next);
    }
  });

  router.patch("/:id/payments/:paymentId/verify", async (req, res, next) => {
    try {
      const id = parseIdParam(req.params.id);
      const paymentId = parseIdParam(req.params.paymentId);
      if (!id || !paymentId) {
        res.status(400).json({
          error: "Invalid order or payment ID.",
          code: "VALIDATION_ERROR",
        });
        return;
      }

      const parsed = verifyPaymentSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: "Invalid payment verification payload.",
          code: "VALIDATION_ERROR",
          details: parsed.error.flatten(),
        });
        return;
      }

      const owner = res.locals.owner as AuthenticatedOwner;
      const result = await verifyAdminOrderPayment(
        id,
        paymentId,
        parsed.data,
        owner.id,
      );
      res.status(200).json(result);
    } catch (err) {
      handleDomainError(err, res, next);
    }
  });

  router.patch("/:id/payments/:paymentId/settle", async (req, res, next) => {
    try {
      const id = parseIdParam(req.params.id);
      const paymentId = parseIdParam(req.params.paymentId);
      if (!id || !paymentId) {
        res.status(400).json({
          error: "Invalid order or payment ID.",
          code: "VALIDATION_ERROR",
        });
        return;
      }

      const parsed = settlePaymentSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: "Invalid payment settlement payload.",
          code: "VALIDATION_ERROR",
          details: parsed.error.flatten(),
        });
        return;
      }

      const owner = res.locals.owner as AuthenticatedOwner;
      const result = await settleAdminOrderPayment(
        id,
        paymentId,
        parsed.data,
        owner.id,
      );
      res.status(200).json(result);
    } catch (err) {
      handleDomainError(err, res, next);
    }
  });

  router.patch("/:id/notes", async (req, res, next) => {
    try {
      const id = parseIdParam(req.params.id);
      if (!id) {
        res
          .status(400)
          .json({ error: "Invalid order ID.", code: "VALIDATION_ERROR" });
        return;
      }

      const parsed = adminUpdateOrderNotesSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: "Invalid order notes payload.",
          code: "VALIDATION_ERROR",
          details: parsed.error.flatten(),
        });
        return;
      }

      const owner = res.locals.owner as AuthenticatedOwner;
      const result = await updateAdminOrderNotes(id, parsed.data, owner.id);
      res.status(200).json(result);
    } catch (err) {
      handleDomainError(err, res, next);
    }
  });

  return router;
}
