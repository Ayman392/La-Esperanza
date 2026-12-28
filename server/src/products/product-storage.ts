import { randomUUID } from "node:crypto";
import { v2 as cloudinary } from "cloudinary";
import sharp, { type Metadata as SharpMetadata } from "sharp";
import { env } from "../config/env.js";
import { MAX_PHOTO_BYTES } from "./product-schemas.js";

const ALLOWED_SHARP_FORMATS = new Set(["jpeg", "png", "webp"]);
const MAX_IMAGE_DIMENSION = 1600;
const MAX_INPUT_PIXELS = 40_000_000;

export class PhotoValidationError extends Error {
  readonly status = 400;
  readonly code = "INVALID_PHOTO";
}

export class StorageConfigError extends Error {
  readonly status = 503;
  readonly code = "STORAGE_NOT_CONFIGURED";
}

export interface UploadedPhotoResult {
  url: string;
  publicId: string;
  width: number;
  height: number;
  bytes: number;
}

export type PhotoUploader = (
  sanitizedWebp: Buffer,
  meta: { width: number; height: number; bytes: number },
) => Promise<UploadedPhotoResult>;

interface CloudinaryCredentials {
  cloudName: string;
  apiKey: string;
  apiSecret: string;
}

const VALID_CLOUD_NAME_RE = /^[a-zA-Z0-9_-]+$/;

function resolveCloudinaryCredentials(): CloudinaryCredentials | null {
  if (
    env.CLOUDINARY_CLOUD_NAME &&
    env.CLOUDINARY_API_KEY &&
    env.CLOUDINARY_API_SECRET
  ) {
    if (!VALID_CLOUD_NAME_RE.test(env.CLOUDINARY_CLOUD_NAME)) {
      throw new StorageConfigError(
        "CLOUDINARY_CLOUD_NAME has an invalid format. Set it to your Cloudinary cloud name only (letters, numbers, hyphens, underscores).",
      );
    }
    return {
      cloudName: env.CLOUDINARY_CLOUD_NAME,
      apiKey: env.CLOUDINARY_API_KEY,
      apiSecret: env.CLOUDINARY_API_SECRET,
    };
  }

  if (env.CLOUDINARY_URL) {
    try {
      const parsed = new URL(env.CLOUDINARY_URL);
      if (
        parsed.protocol === "cloudinary:" &&
        parsed.hostname &&
        parsed.username &&
        parsed.password
      ) {
        return {
          cloudName: decodeURIComponent(parsed.hostname),
          apiKey: decodeURIComponent(parsed.username),
          apiSecret: decodeURIComponent(parsed.password),
        };
      }
    } catch {
      return null;
    }
  }

  return null;
}

/**
 * Validates actual image binary content using sharp (rejecting non-images, SVGs,
 * GIFs, and disguised payloads), strips EXIF/metadata, caps dimensions to 1600px,
 * and re-encodes to WebP for fast mobile storefront loading.
 */
export async function sanitizeAndOptimizeProductPhoto(
  inputBuffer: Buffer,
): Promise<{ buffer: Buffer; width: number; height: number; bytes: number }> {
  if (inputBuffer.length === 0) {
    throw new PhotoValidationError("Uploaded file is empty.");
  }

  if (inputBuffer.length > MAX_PHOTO_BYTES) {
    throw new PhotoValidationError("Photo must be 5 MB or smaller.");
  }

  let metadata: SharpMetadata;
  try {
    metadata = await sharp(inputBuffer, {
      failOn: "error",
      limitInputPixels: MAX_INPUT_PIXELS,
    }).metadata();
  } catch {
    throw new PhotoValidationError(
      "File could not be decoded as a valid JPEG, PNG, or WebP image.",
    );
  }

  if (!metadata.format || !ALLOWED_SHARP_FORMATS.has(metadata.format)) {
    throw new PhotoValidationError(
      "Only JPEG, PNG, and WebP images are allowed.",
    );
  }

  if (!metadata.width || !metadata.height) {
    throw new PhotoValidationError("Image dimensions are invalid.");
  }

  try {
    // .rotate() normalizes EXIF orientation; omitting .withMetadata() strips all EXIF/GPS tags.
    const { data, info } = await sharp(inputBuffer, {
      failOn: "error",
      limitInputPixels: MAX_INPUT_PIXELS,
    })
      .rotate()
      .resize({
        width: MAX_IMAGE_DIMENSION,
        height: MAX_IMAGE_DIMENSION,
        fit: "inside",
        withoutEnlargement: true,
      })
      .webp({ quality: 84 })
      .toBuffer({ resolveWithObject: true });

    return {
      buffer: data,
      width: info.width,
      height: info.height,
      bytes: data.length,
    };
  } catch {
    throw new PhotoValidationError("Failed to process image file.");
  }
}

/**
 * Signed server-side upload to Cloudinary using API key + API secret on the server.
 * Never uses unsigned presets or exposes credentials to the browser.
 */
export const uploadBufferToCloudinary: PhotoUploader = async (
  sanitizedWebp,
) => {
  const creds = resolveCloudinaryCredentials();
  if (!creds) {
    throw new StorageConfigError(
      "Cloudinary credentials are not configured on the server.",
    );
  }

  cloudinary.config({
    cloud_name: creds.cloudName,
    api_key: creds.apiKey,
    api_secret: creds.apiSecret,
    secure: true,
  });

  const publicId = randomUUID();

  return new Promise<UploadedPhotoResult>((resolve, reject) => {
    const uploadStream = cloudinary.uploader.upload_stream(
      {
        folder: env.CLOUDINARY_FOLDER,
        public_id: publicId,
        resource_type: "image",
        format: "webp",
        type: "upload",
        overwrite: false,
        unique_filename: false,
      },
      (error, result) => {
        if (error || !result?.secure_url) {
          reject(new Error("Cloud photo upload failed"));
          return;
        }
        resolve({
          url: result.secure_url,
          publicId: result.public_id,
          width: result.width,
          height: result.height,
          bytes: result.bytes,
        });
      },
    );

    uploadStream.end(sanitizedWebp);
  });
};

export async function processAndUploadProductPhoto(
  inputBuffer: Buffer,
  uploader: PhotoUploader = uploadBufferToCloudinary,
): Promise<UploadedPhotoResult> {
  const sanitized = await sanitizeAndOptimizeProductPhoto(inputBuffer);
  return uploader(sanitized.buffer, {
    width: sanitized.width,
    height: sanitized.height,
    bytes: sanitized.bytes,
  });
}
