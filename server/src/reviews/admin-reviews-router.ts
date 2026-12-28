import express from "express";
import type { AuthenticatedOwner } from "../middleware/auth.js";
import {
  createAdminReviewSchema,
  listAdminReviewsQuerySchema,
  updateAdminReviewSchema,
} from "./review-schemas.js";
import {
  createAdminReview,
  deleteAdminReview,
  deleteAllDemoReviews,
  listAdminReviews,
  ReviewValidationError,
  updateAdminReview,
} from "./review-service.js";

export function createAdminReviewsRouter() {
  const router = express.Router();

  router.get("/", async (req, res, next) => {
    try {
      const parsed = listAdminReviewsQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        res.status(400).json({
          error: "Invalid query parameters",
          details: parsed.error.flatten().fieldErrors,
        });
        return;
      }

      const result = await listAdminReviews(parsed.data);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.post("/", async (req, res, next) => {
    try {
      const parsed = createAdminReviewSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: "Please fix the highlighted fields.",
          details: parsed.error.flatten(),
        });
        return;
      }

      const owner = res.locals.owner as AuthenticatedOwner;
      const review = await createAdminReview(parsed.data, owner.id);
      res.status(201).json({ review });
    } catch (err) {
      if (err instanceof ReviewValidationError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      next(err);
    }
  });

  router.patch("/:id", async (req, res, next) => {
    try {
      const id = String(req.params.id ?? "").trim();
      if (!id || id.length > 64) {
        res.status(400).json({ error: "Invalid review ID" });
        return;
      }

      const parsed = updateAdminReviewSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: "Please fix the highlighted fields.",
          details: parsed.error.flatten(),
        });
        return;
      }

      const owner = res.locals.owner as AuthenticatedOwner;
      const review = await updateAdminReview(id, parsed.data, owner.id);
      if (!review) {
        res.status(404).json({ error: "Review not found" });
        return;
      }

      res.status(200).json({ review });
    } catch (err) {
      if (err instanceof ReviewValidationError) {
        res.status(err.status).json({ error: err.message });
        return;
      }
      next(err);
    }
  });

  // IMPORTANT: Registered BEFORE DELETE /:id so "/demo" is never matched as an :id param.
  router.delete("/demo", async (_req, res, next) => {
    try {
      const owner = res.locals.owner as AuthenticatedOwner;
      const result = await deleteAllDemoReviews(owner.id);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.delete("/:id", async (req, res, next) => {
    try {
      const id = String(req.params.id ?? "").trim();
      if (!id || id.length > 64) {
        res.status(400).json({ error: "Invalid review ID" });
        return;
      }

      const owner = res.locals.owner as AuthenticatedOwner;
      const deleted = await deleteAdminReview(id, owner.id);
      if (!deleted) {
        res.status(404).json({ error: "Review not found" });
        return;
      }

      res.status(200).json({ deleted });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
