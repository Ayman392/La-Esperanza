import express from "express";
import type { AuthenticatedOwner } from "../middleware/auth.js";
import {
  adminListCustomersQuerySchema,
  adminUpdateCustomerSchema,
} from "./customer-schemas.js";
import {
  CustomerDomainError,
  getAdminCustomerDetail,
  listAdminCustomers,
  updateAdminCustomer,
} from "./customer-service.js";

function handleCustomerError(
  err: unknown,
  res: express.Response,
  next: express.NextFunction,
) {
  if (err instanceof CustomerDomainError) {
    res.status(err.status).json({
      error: err.message,
      code: err.code,
    });
    return;
  }
  next(err);
}

export function createAdminCustomersRouter() {
  const router = express.Router();

  router.get("/", async (req, res, next) => {
    try {
      const parsed = adminListCustomersQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        res.status(400).json({
          error: "Invalid customer list query parameters.",
          code: "VALIDATION_ERROR",
          details: parsed.error.flatten().fieldErrors,
        });
        return;
      }

      const result = await listAdminCustomers(parsed.data);
      res.status(200).json(result);
    } catch (err) {
      handleCustomerError(err, res, next);
    }
  });

  router.get("/:id", async (req, res, next) => {
    try {
      const customerId = req.params.id?.trim();
      if (!customerId) {
        res.status(400).json({
          error: "Customer ID is required.",
          code: "VALIDATION_ERROR",
        });
        return;
      }

      const customer = await getAdminCustomerDetail(customerId);
      res.status(200).json({ customer });
    } catch (err) {
      handleCustomerError(err, res, next);
    }
  });

  router.patch("/:id", async (req, res, next) => {
    try {
      const owner = res.locals.owner as AuthenticatedOwner;
      const customerId = req.params.id?.trim();
      if (!customerId) {
        res.status(400).json({
          error: "Customer ID is required.",
          code: "VALIDATION_ERROR",
        });
        return;
      }

      const parsed = adminUpdateCustomerSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: "Please fix the highlighted customer fields.",
          code: "VALIDATION_ERROR",
          details: parsed.error.flatten(),
        });
        return;
      }

      const customer = await updateAdminCustomer(
        customerId,
        parsed.data,
        owner.id,
      );
      res.status(200).json({ customer });
    } catch (err) {
      handleCustomerError(err, res, next);
    }
  });

  return router;
}
