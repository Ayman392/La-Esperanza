import express from "express";
import { adminOverviewQuerySchema } from "./overview-schemas.js";
import { getAdminOverview } from "./overview-service.js";

export function createAdminOverviewRouter() {
  const router = express.Router();

  router.get("/", async (req, res, next) => {
    try {
      const parsed = adminOverviewQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        res.status(400).json({
          error: "Invalid overview query parameters.",
          code: "VALIDATION_ERROR",
          details: parsed.error.flatten().fieldErrors,
        });
        return;
      }

      const data = await getAdminOverview(parsed.data.range);
      res.status(200).json(data);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
