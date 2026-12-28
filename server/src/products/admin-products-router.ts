import express, { type RequestHandler } from "express";
import { rateLimit } from "express-rate-limit";
import multer, { MulterError } from "multer";
import type { AuthenticatedOwner } from "../middleware/auth.js";
import {
  listProductsQuerySchema,
  MAX_PHOTO_BYTES,
  productPayloadSchema,
  productStatusSchema,
} from "./product-schemas.js";
import {
  ADMIN_PRODUCT_DEFAULTS,
  createAdminProduct,
  getAdminProductById,
  listAdminProducts,
  setAdminProductStatus,
  updateAdminProduct,
} from "./product-service.js";
import {
  type PhotoUploader,
  PhotoValidationError,
  processAndUploadProductPhoto,
  StorageConfigError,
  uploadBufferToCloudinary,
} from "./product-storage.js";

export interface AdminProductsRouterOptions {
  photoUploader?: PhotoUploader | undefined;
}

const FIFTEEN_MINUTES_MS = 15 * 60 * 1000;

export function createAdminProductsRouter(
  options: AdminProductsRouterOptions = {},
) {
  const router = express.Router();
  const photoUploader = options.photoUploader ?? uploadBufferToCloudinary;

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: MAX_PHOTO_BYTES,
      files: 1,
    },
  });

  const photoUploadRateLimiter = rateLimit({
    windowMs: FIFTEEN_MINUTES_MS,
    limit: 40,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: {
      error: "Too many photo uploads. Please wait a few minutes and try again.",
      code: "RATE_LIMIT_EXCEEDED",
    },
  });

  const handleSinglePhotoUpload: RequestHandler = (req, res, next) => {
    upload.single("photo")(req, res, (err) => {
      if (err instanceof MulterError) {
        if (err.code === "LIMIT_FILE_SIZE") {
          res.status(400).json({
            error: "Photo must be 5 MB or smaller.",
            code: "FILE_TOO_LARGE",
          });
          return;
        }
        res.status(400).json({
          error: "Invalid photo upload request.",
          code: "INVALID_UPLOAD",
        });
        return;
      }
      if (err) {
        next(err);
        return;
      }
      next();
    });
  };

  router.get("/", async (req, res, next) => {
    try {
      const parsed = listProductsQuerySchema.safeParse(req.query);
      if (!parsed.success) {
        res.status(400).json({
          error: "Invalid query parameters",
          details: parsed.error.flatten().fieldErrors,
        });
        return;
      }

      const result = await listAdminProducts(parsed.data);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  });

  router.get("/defaults", (_req, res) => {
    res.status(200).json({ defaults: ADMIN_PRODUCT_DEFAULTS });
  });

  router.post(
    "/photos",
    photoUploadRateLimiter,
    handleSinglePhotoUpload,
    async (req, res, next) => {
      try {
        if (!req.file?.buffer) {
          res.status(400).json({
            error: "Please select an image file to upload.",
            code: "MISSING_PHOTO",
          });
          return;
        }

        const uploaded = await processAndUploadProductPhoto(
          req.file.buffer,
          photoUploader,
        );
        res.status(201).json({ photo: uploaded });
      } catch (err) {
        if (err instanceof PhotoValidationError) {
          res.status(err.status).json({ error: err.message, code: err.code });
          return;
        }
        if (err instanceof StorageConfigError) {
          res.status(err.status).json({ error: err.message, code: err.code });
          return;
        }
        next(err);
      }
    },
  );

  router.get("/:id", async (req, res, next) => {
    try {
      const id = String(req.params.id ?? "").trim();
      if (!id || id.length > 64) {
        res.status(400).json({ error: "Invalid product ID" });
        return;
      }

      const product = await getAdminProductById(id);
      if (!product) {
        res.status(404).json({ error: "Product not found" });
        return;
      }

      res.status(200).json({ product, defaults: ADMIN_PRODUCT_DEFAULTS });
    } catch (err) {
      next(err);
    }
  });

  router.post("/", async (req, res, next) => {
    try {
      const parsed = productPayloadSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: "Please fix the highlighted fields.",
          details: parsed.error.flatten(),
        });
        return;
      }

      const owner = res.locals.owner as AuthenticatedOwner;
      const product = await createAdminProduct(parsed.data, owner.id);
      res.status(201).json({ product });
    } catch (err) {
      next(err);
    }
  });

  router.patch("/:id", async (req, res, next) => {
    try {
      const id = String(req.params.id ?? "").trim();
      if (!id || id.length > 64) {
        res.status(400).json({ error: "Invalid product ID" });
        return;
      }

      const parsed = productPayloadSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: "Please fix the highlighted fields.",
          details: parsed.error.flatten(),
        });
        return;
      }

      const owner = res.locals.owner as AuthenticatedOwner;
      const product = await updateAdminProduct(id, parsed.data, owner.id);
      if (!product) {
        res.status(404).json({ error: "Product not found" });
        return;
      }

      res.status(200).json({ product });
    } catch (err) {
      next(err);
    }
  });

  router.patch("/:id/status", async (req, res, next) => {
    try {
      const id = String(req.params.id ?? "").trim();
      if (!id || id.length > 64) {
        res.status(400).json({ error: "Invalid product ID" });
        return;
      }

      const parsed = productStatusSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error: "Invalid status payload.",
          details: parsed.error.flatten(),
        });
        return;
      }

      const owner = res.locals.owner as AuthenticatedOwner;
      const product = await setAdminProductStatus(
        id,
        parsed.data.isActive,
        owner.id,
      );
      if (!product) {
        res.status(404).json({ error: "Product not found" });
        return;
      }

      res.status(200).json({ product });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
