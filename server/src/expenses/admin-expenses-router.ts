import express from "express";
import type { AuthenticatedOwner } from "../middleware/auth.js";
import {
  adminCreateExpenseSchema,
  adminDeleteExpenseSchema,
  adminListExpensesQuerySchema,
  adminUpdateExpenseSchema,
} from "./expense-schemas.js";
import {
  ExpenseDomainError,
  createAdminExpense,
  deleteAdminExpense,
  getAdminExpensesMeta,
  listAdminExpenses,
  updateAdminExpense,
} from "./expense-service.js";

function handleExpenseError(
  err: unknown,
  res: express.Response,
  next: express.NextFunction,
) {
  if (err instanceof ExpenseDomainError) {
    res.status(err.status).json({
      error: err.message,
      code: err.code,
    });
    return;
  }
  next(err);
}

export function createAdminExpensesRouter() {
  const router = express.Router();

  // Registered strictly BEFORE any /:id route
  router.get("/meta", async (_req, res, next) => {
    try {
      const meta = await getAdminExpensesMeta();
      res.status(200).json(meta);
    } catch (err) {
      handleExpenseError(err, res, next);
    }
  });

  router.get("/", async (req, res, next) => {
    try {
      const parsed = adminListExpensesQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        res.status(400).json({
          error: "Invalid expense list query parameters.",
          code: "VALIDATION_ERROR",
          details: parsed.error.flatten().fieldErrors,
        });
        return;
      }

      const result = await listAdminExpenses(parsed.data);
      res.status(200).json(result);
    } catch (err) {
      handleExpenseError(err, res, next);
    }
  });

  router.post("/", async (req, res, next) => {
    try {
      const owner = res.locals.owner as AuthenticatedOwner;
      const parsed = adminCreateExpenseSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: "Please fix the highlighted expense fields.",
          code: "VALIDATION_ERROR",
          details: parsed.error.flatten(),
        });
        return;
      }

      const expense = await createAdminExpense(parsed.data, owner.id);
      res.status(201).json({ expense });
    } catch (err) {
      handleExpenseError(err, res, next);
    }
  });

  router.patch("/:id", async (req, res, next) => {
    try {
      const owner = res.locals.owner as AuthenticatedOwner;
      const expenseId = req.params.id?.trim();
      if (!expenseId) {
        res.status(400).json({
          error: "Expense ID is required.",
          code: "VALIDATION_ERROR",
        });
        return;
      }

      const parsed = adminUpdateExpenseSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: "Please fix the highlighted expense fields.",
          code: "VALIDATION_ERROR",
          details: parsed.error.flatten(),
        });
        return;
      }

      const expense = await updateAdminExpense(
        expenseId,
        parsed.data,
        owner.id,
      );
      res.status(200).json({ expense });
    } catch (err) {
      handleExpenseError(err, res, next);
    }
  });

  router.delete("/:id", async (req, res, next) => {
    try {
      const owner = res.locals.owner as AuthenticatedOwner;
      const expenseId = req.params.id?.trim();
      if (!expenseId) {
        res.status(400).json({
          error: "Expense ID is required.",
          code: "VALIDATION_ERROR",
        });
        return;
      }

      const parsed = adminDeleteExpenseSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: "A deletion reason (3–300 characters) is required.",
          code: "VALIDATION_ERROR",
          details: parsed.error.flatten(),
        });
        return;
      }

      const result = await deleteAdminExpense(expenseId, parsed.data, owner.id);
      res.status(200).json(result);
    } catch (err) {
      handleExpenseError(err, res, next);
    }
  });

  return router;
}
