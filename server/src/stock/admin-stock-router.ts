import express from "express";
import type { AuthenticatedOwner } from "../middleware/auth.js";
import {
  adjustStockSchema,
  fillBatchSchema,
  stockMovementsQuerySchema,
  stockOverviewQuerySchema,
  suggestBatchNumberQuerySchema,
  updateThresholdSchema,
} from "./stock-schemas.js";
import {
  adjustOrWriteOffStock,
  getAdminStockSummary,
  listAdminStockMovements,
  listAdminStockOverview,
  recordFilledBatch,
  StockDomainError,
  suggestNextBatchNumber,
  updateVariantLowStockThreshold,
} from "./stock-service.js";

export function createAdminStockRouter() {
  const router = express.Router();

  router.get("/summary", async (_req, res, next) => {
    try {
      const summary = await getAdminStockSummary();
      res.status(200).json({ summary });
    } catch (err) {
      next(err);
    }
  });

  router.get("/overview", async (req, res, next) => {
    try {
      const parsed = stockOverviewQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        res.status(400).json({
          error: "Invalid stock query parameters.",
          details: parsed.error.flatten().fieldErrors,
        });
        return;
      }

      const data = await listAdminStockOverview(parsed.data);
      res.status(200).json(data);
    } catch (err) {
      next(err);
    }
  });

  router.get("/batches/suggest", async (req, res, next) => {
    try {
      const parsed = suggestBatchNumberQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        res.status(400).json({
          error: "Invalid batch suggestion parameters.",
          details: parsed.error.flatten().fieldErrors,
        });
        return;
      }

      const suggestion = await suggestNextBatchNumber(parsed.data);
      res.status(200).json(suggestion);
    } catch (err) {
      if (err instanceof StockDomainError) {
        res.status(err.status).json({ error: err.message, code: err.code });
        return;
      }
      next(err);
    }
  });

  router.post("/batches", async (req, res, next) => {
    try {
      const parsed = fillBatchSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: "Please fix the highlighted fields.",
          details: parsed.error.flatten(),
        });
        return;
      }

      const owner = res.locals.owner as AuthenticatedOwner;
      const result = await recordFilledBatch(parsed.data, owner.id);
      res.status(result.replayed ? 200 : 201).json(result);
    } catch (err) {
      if (err instanceof StockDomainError) {
        res.status(err.status).json({ error: err.message, code: err.code });
        return;
      }
      next(err);
    }
  });

  router.post("/adjustments", async (req, res, next) => {
    try {
      const parsed = adjustStockSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: "Please fix the highlighted fields.",
          details: parsed.error.flatten(),
        });
        return;
      }

      const owner = res.locals.owner as AuthenticatedOwner;
      const result = await adjustOrWriteOffStock(parsed.data, owner.id);
      res.status(result.replayed ? 200 : 201).json(result);
    } catch (err) {
      if (err instanceof StockDomainError) {
        res.status(err.status).json({ error: err.message, code: err.code });
        return;
      }
      next(err);
    }
  });

  router.patch("/variants/:variantId/threshold", async (req, res, next) => {
    try {
      const variantId = String(req.params.variantId ?? "").trim();
      if (!variantId || variantId.length > 64) {
        res.status(400).json({ error: "Invalid variant ID." });
        return;
      }

      const parsed = updateThresholdSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: "Please enter a valid low-stock limit (0 or more).",
          details: parsed.error.flatten(),
        });
        return;
      }

      const owner = res.locals.owner as AuthenticatedOwner;
      const variant = await updateVariantLowStockThreshold(
        variantId,
        parsed.data.lowStockThreshold,
        owner.id,
      );
      res.status(200).json({ variant });
    } catch (err) {
      if (err instanceof StockDomainError) {
        res.status(err.status).json({ error: err.message, code: err.code });
        return;
      }
      next(err);
    }
  });

  router.get("/movements", async (req, res, next) => {
    try {
      const parsed = stockMovementsQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        res.status(400).json({
          error: "Invalid movement query parameters.",
          details: parsed.error.flatten().fieldErrors,
        });
        return;
      }

      const data = await listAdminStockMovements(parsed.data);
      res.status(200).json(data);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
