import express from "express";
import type { PublicProductsRevalidator } from "../lib/revalidate-client.js";
import type { AuthenticatedOwner } from "../middleware/auth.js";
import {
  getAdminStoreSettings,
  updateAdminStoreSettings,
} from "./admin-settings-service.js";
import { adminUpdateStoreSettingsSchema } from "./settings-schemas.js";

export interface AdminSettingsRouterOptions {
  revalidatePublicProducts?: PublicProductsRevalidator | undefined;
}

export function createAdminSettingsRouter(
  options: AdminSettingsRouterOptions = {},
) {
  const router = express.Router();

  router.get("/", async (_req, res, next) => {
    try {
      const data = await getAdminStoreSettings();
      res.status(200).json(data);
    } catch (err) {
      next(err);
    }
  });

  router.patch("/", async (req, res, next) => {
    try {
      const owner = res.locals.owner as AuthenticatedOwner;
      const parsed = adminUpdateStoreSettingsSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: "Please fix the highlighted store settings.",
          code: "VALIDATION_ERROR",
          details: parsed.error.flatten(),
        });
        return;
      }

      const data = await updateAdminStoreSettings(parsed.data, owner.id, {
        revalidatePublicProducts: options.revalidatePublicProducts,
      });
      res.status(200).json(data);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
