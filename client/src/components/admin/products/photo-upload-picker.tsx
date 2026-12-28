"use client";

import {
  ArrowLeft,
  ArrowRight,
  ImagePlus,
  Loader2,
  Trash2,
} from "lucide-react";
import Image from "next/image";
import { type DragEvent, useRef, useState } from "react";
import { Button } from "@/components/ui/button";

interface PhotoUploadPickerProps {
  urls: string[];
  maxPhotos: number;
  onChange: (next: string[]) => void;
  onUploadingChange?: (uploading: boolean) => void;
  disabled?: boolean;
}

const ALLOWED_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const MAX_FILE_BYTES = 5 * 1024 * 1024;

export default function PhotoUploadPicker({
  urls,
  maxPhotos,
  onChange,
  onUploadingChange,
  disabled = false,
}: PhotoUploadPickerProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploadingCount, setUploadingCount] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isUploading = uploadingCount > 0;
  const remainingSlots = Math.max(0, maxPhotos - urls.length);

  const uploadFiles = async (fileList: FileList | File[]) => {
    const incoming = Array.from(fileList);
    if (incoming.length === 0) return;

    if (remainingSlots === 0) {
      setError(`You can upload up to ${maxPhotos} photos per perfume.`);
      return;
    }

    const batch = incoming.slice(0, remainingSlots);
    if (incoming.length > remainingSlots) {
      setError(
        `Only ${remainingSlots} more photo${remainingSlots === 1 ? "" : "s"} can be added (max ${maxPhotos}).`,
      );
    } else {
      setError(null);
    }

    const validFiles: File[] = [];
    for (const file of batch) {
      if (!ALLOWED_TYPES.has(file.type)) {
        setError("Only JPEG, PNG, and WebP photos are supported.");
        continue;
      }
      if (file.size > MAX_FILE_BYTES) {
        setError(`"${file.name}" exceeds the 5 MB limit.`);
        continue;
      }
      validFiles.push(file);
    }

    if (validFiles.length === 0) return;

    setUploadingCount(validFiles.length);
    onUploadingChange?.(true);

    const addedUrls: string[] = [];
    let firstError: string | null = null;

    for (const file of validFiles) {
      const formData = new FormData();
      formData.append("photo", file);

      try {
        const res = await fetch("/api/admin/products/photos", {
          method: "POST",
          credentials: "same-origin",
          body: formData,
        });
        const payload = (await res.json().catch(() => null)) as {
          photo?: { url?: string };
          error?: string;
        } | null;

        if (!res.ok || !payload?.photo?.url) {
          firstError ??=
            payload?.error ?? `Could not upload "${file.name}". Please retry.`;
        } else {
          addedUrls.push(payload.photo.url);
        }
      } catch {
        firstError ??= "Network error while uploading photo. Please retry.";
      } finally {
        setUploadingCount((count) => Math.max(0, count - 1));
      }
    }

    onUploadingChange?.(false);

    if (addedUrls.length > 0) {
      const next = Array.from(new Set([...urls, ...addedUrls])).slice(
        0,
        maxPhotos,
      );
      onChange(next);
    }
    if (firstError) {
      setError(firstError);
    }
    if (inputRef.current) {
      inputRef.current.value = "";
    }
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    if (disabled || isUploading) return;
    void uploadFiles(event.dataTransfer.files);
  };

  const movePhoto = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= urls.length) return;
    const next = [...urls];
    const current = next[index];
    const swap = next[target];
    if (!current || !swap) return;
    next[index] = swap;
    next[target] = current;
    onChange(next);
  };

  const removePhoto = (index: number) => {
    onChange(urls.filter((_, idx) => idx !== index));
    setError(null);
  };

  return (
    <div className="gd-field">
      <div
        className="gd-photo-drop"
        data-dragging={dragging}
        onDragLeave={() => setDragging(false)}
        onDragOver={(event) => {
          event.preventDefault();
          if (!disabled && !isUploading) setDragging(true);
        }}
        onDrop={handleDrop}
      >
        <div>
          <strong className="block text-xs font-bold">
            Upload perfume photos ({urls.length}/{maxPhotos})
          </strong>
          <span className="gd-field-hint">
            JPEG, PNG, or WebP up to 5 MB each. Optimized and uploaded securely
            via server.
          </span>
        </div>

        <input
          accept="image/jpeg,image/png,image/webp"
          className="sr-only"
          disabled={disabled || isUploading || remainingSlots === 0}
          multiple
          onChange={(event) => {
            if (event.target.files) {
              void uploadFiles(event.target.files);
            }
          }}
          ref={inputRef}
          type="file"
        />

        <Button
          className="gd-secondary"
          disabled={disabled || isUploading || remainingSlots === 0}
          onClick={() => inputRef.current?.click()}
          type="button"
          variant="outline"
        >
          {isUploading ? (
            <>
              <Loader2 aria-hidden="true" className="size-4 animate-spin" />
              Uploading ({uploadingCount})…
            </>
          ) : (
            <>
              <ImagePlus aria-hidden="true" className="size-4" />
              Choose photos
            </>
          )}
        </Button>
      </div>

      {error ? (
        <div className="gd-alert-error" role="alert">
          {error}
        </div>
      ) : null}

      {urls.length > 0 ? (
        <div className="gd-photo-grid">
          {urls.map((url, index) => (
            <div className="gd-photo-card" key={url}>
              <div className="gd-photo-preview">
                <Image
                  alt={`Perfume photo ${index + 1}`}
                  fill
                  sizes="140px"
                  src={url}
                />
                {index === 0 ? (
                  <span className="gd-photo-badge">Cover</span>
                ) : null}
              </div>
              <div className="gd-photo-actions">
                <button
                  aria-label="Move photo left"
                  disabled={disabled || index === 0}
                  onClick={() => movePhoto(index, -1)}
                  title="Move left"
                  type="button"
                >
                  <ArrowLeft aria-hidden="true" className="size-3.5" />
                </button>
                <button
                  aria-label="Move photo right"
                  disabled={disabled || index === urls.length - 1}
                  onClick={() => movePhoto(index, 1)}
                  title="Move right"
                  type="button"
                >
                  <ArrowRight aria-hidden="true" className="size-3.5" />
                </button>
                <button
                  aria-label={`Remove photo ${index + 1}`}
                  disabled={disabled}
                  onClick={() => removePhoto(index)}
                  title="Remove photo"
                  type="button"
                >
                  <Trash2 aria-hidden="true" className="size-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
