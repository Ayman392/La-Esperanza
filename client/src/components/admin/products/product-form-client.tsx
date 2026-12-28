"use client";

import { ArrowLeft, Loader2, Save } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import AdminPageHeader from "@/components/admin/admin-page-header";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import type {
  AdminProduct,
  AdminProductDefaults,
  PerfumeGender,
  ProductFormPayload,
  VariantSize,
} from "@/lib/admin-products-api";
import { triggerPublicProductsRevalidate } from "@/lib/revalidate-public-products";
import NotesTagInput from "./notes-tag-input";
import PhotoUploadPicker from "./photo-upload-picker";

const VARIANT_ORDER: readonly VariantSize[] = [
  "BOTTLE_15ML",
  "BOTTLE_30ML",
  "TESTER_1_5ML",
] as const;

interface VariantDraft {
  sizeType: VariantSize;
  sizeLabel: string;
  priceText: string;
  costText: string;
  isActive: boolean;
  stockOnHand: number;
  stockReserved: number;
}

interface ProductFormClientProps {
  mode: "create" | "edit";
  defaults: AdminProductDefaults;
  product?: AdminProduct;
}

function buildInitialVariants(
  defaults: AdminProductDefaults,
  product?: AdminProduct,
): VariantDraft[] {
  return VARIANT_ORDER.map((sizeType) => {
    const existing = product?.variants.find((v) => v.sizeType === sizeType);
    return {
      sizeType,
      sizeLabel: existing?.sizeLabel ?? defaults.sizeLabels[sizeType],
      priceText: String(existing?.priceBdt ?? defaults.pricesBdt[sizeType]),
      costText:
        existing?.costBdt !== null && existing?.costBdt !== undefined
          ? String(existing.costBdt)
          : "",
      isActive: existing ? existing.isActive : true,
      stockOnHand: existing?.stockOnHand ?? 0,
      stockReserved: existing?.stockReserved ?? 0,
    };
  });
}

function parseWholeTaka(raw: string): number | null {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isSafeInteger(parsed) || parsed < 0 || parsed > 1_000_000) {
    return null;
  }
  return parsed;
}

export default function ProductFormClient({
  mode,
  defaults,
  product,
}: ProductFormClientProps) {
  const router = useRouter();

  const [name, setName] = useState(product?.name ?? "");
  const [inspiredBy, setInspiredBy] = useState(product?.inspiredBy ?? "");
  const [gender, setGender] = useState<PerfumeGender>(
    product?.gender ?? "MEN",
  );
  const [concentration, setConcentration] = useState(
    product?.concentration ?? "EDP",
  );
  const [description, setDescription] = useState(product?.description ?? "");
  const [topNotes, setTopNotes] = useState<string[]>(product?.topNotes ?? []);
  const [heartNotes, setHeartNotes] = useState<string[]>(
    product?.heartNotes ?? [],
  );
  const [baseNotes, setBaseNotes] = useState<string[]>(
    product?.baseNotes ?? [],
  );
  const [longevity, setLongevity] = useState(product?.longevity ?? "");
  const [projection, setProjection] = useState(product?.projection ?? "");
  const [seasons, setSeasons] = useState<string[]>(product?.seasons ?? []);
  const [occasions, setOccasions] = useState<string[]>(
    product?.occasions ?? [],
  );
  const [imageUrls, setImageUrls] = useState<string[]>(
    product?.imageUrls ?? [],
  );
  const [isActive, setIsActive] = useState(product?.isActive ?? true);
  const [variants, setVariants] = useState<VariantDraft[]>(() =>
    buildInitialVariants(defaults, product),
  );

  const [photoUploading, setPhotoUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const togglePreset = (
    list: string[],
    setList: (next: string[]) => void,
    value: string,
  ) => {
    if (list.includes(value)) {
      setList(list.filter((item) => item !== value));
    } else {
      setList([...list, value]);
    }
  };

  const updateVariant = (
    sizeType: VariantSize,
    patch: Partial<VariantDraft>,
  ) => {
    setVariants((prev) =>
      prev.map((row) =>
        row.sizeType === sizeType ? { ...row, ...patch } : row,
      ),
    );
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting || photoUploading) return;

    const trimmedName = name.trim();
    const trimmedInspired = inspiredBy.trim();
    const trimmedConcentration = concentration.trim();

    if (!trimmedName) {
      setError("Perfume name is required.");
      return;
    }
    if (!trimmedInspired) {
      setError("Inspired-by reference is required.");
      return;
    }
    if (!trimmedConcentration) {
      setError("Concentration is required (e.g. EDP).");
      return;
    }

    const parsedVariants: ProductFormPayload["variants"] = [];
    for (const row of variants) {
      const priceBdt = parseWholeTaka(row.priceText);
      if (priceBdt === null) {
        setError(
          `Enter a valid whole-taka price (0 or more) for ${row.sizeLabel}.`,
        );
        return;
      }

      let costBdt: number | null = null;
      if (row.costText.trim().length > 0) {
        const parsedCost = parseWholeTaka(row.costText);
        if (parsedCost === null) {
          setError(
            `Enter a valid whole-taka cost (or leave blank) for ${row.sizeLabel}.`,
          );
          return;
        }
        costBdt = parsedCost;
      }

      parsedVariants.push({
        sizeType: row.sizeType,
        priceBdt,
        costBdt,
        isActive: row.isActive,
      });
    }

    const payload: ProductFormPayload = {
      name: trimmedName,
      inspiredBy: trimmedInspired,
      gender,
      concentration: trimmedConcentration,
      description: description.trim().length > 0 ? description.trim() : null,
      topNotes,
      heartNotes,
      baseNotes,
      longevity: longevity.trim().length > 0 ? longevity.trim() : null,
      projection: projection.trim().length > 0 ? projection.trim() : null,
      seasons,
      occasions,
      imageUrls,
      isActive,
      variants: parsedVariants,
    };

    setSubmitting(true);
    setError(null);

    try {
      const endpoint =
        mode === "create"
          ? "/api/admin/products"
          : `/api/admin/products/${encodeURIComponent(product?.id ?? "")}`;
      const res = await fetch(endpoint, {
        method: mode === "create" ? "POST" : "PATCH",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const body = (await res.json().catch(() => null)) as {
        error?: string;
        details?: {
          formErrors?: string[];
          fieldErrors?: Record<string, string[] | undefined>;
        };
      } | null;

      if (!res.ok) {
        const firstFieldError = body?.details?.fieldErrors
          ? Object.values(body.details.fieldErrors).flat().find(Boolean)
          : undefined;
        const firstFormError = body?.details?.formErrors?.find(Boolean);
        setError(
          firstFieldError ??
            firstFormError ??
            body?.error ??
            "Could not save perfume. Please check the fields and try again.",
        );
        return;
      }

      await triggerPublicProductsRevalidate();
      router.push("/admin/products");
      router.refresh();
    } catch {
      setError("Could not reach the server. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <AdminPageHeader
        actions={
          <Link className="gd-secondary" href="/admin/products">
            <ArrowLeft aria-hidden="true" />
            Back to products
          </Link>
        }
        description={
          mode === "create"
            ? "Add a new perfume with scent notes, photos, and editable BDT prices."
            : `Editing ${product?.name ?? "perfume"}. Stock counts are managed separately in Stock.`
        }
        title={mode === "create" ? "Add perfume" : "Edit perfume"}
      />

      <form className="gd-form-stack" method="post" onSubmit={handleSubmit}>
        {error ? (
          <div className="gd-alert-error" role="alert">
            {error}
          </div>
        ) : null}

        <section className="gd-panel" data-gd-enter>
          <header className="gd-panel-head">
            <div>
              <h2>Basic details</h2>
              <p>Perfume identity, classification, and storefront visibility.</p>
            </div>
          </header>

          <div className="gd-form-grid">
            <div className="gd-field">
              <Label htmlFor="product-name">Perfume name</Label>
              <Input
                className="gd-input"
                disabled={submitting}
                id="product-name"
                maxLength={120}
                onChange={(event) => setName(event.target.value)}
                placeholder="e.g. Noir Royale"
                required
                value={name}
              />
            </div>

            <div className="gd-field">
              <Label htmlFor="product-inspired-by">Inspired by</Label>
              <Input
                className="gd-input"
                disabled={submitting}
                id="product-inspired-by"
                maxLength={160}
                onChange={(event) => setInspiredBy(event.target.value)}
                placeholder="e.g. Dior Sauvage EDP"
                required
                value={inspiredBy}
              />
            </div>

            <div className="gd-field">
              <Label htmlFor="product-gender">Gender</Label>
              <Select
                disabled={submitting}
                onValueChange={(value) => setGender(value as PerfumeGender)}
                value={gender}
              >
                <SelectTrigger
                  className="gd-select-trigger w-full"
                  id="product-gender"
                >
                  <SelectValue placeholder="Select gender" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="MEN">Men</SelectItem>
                  <SelectItem value="WOMEN">Women</SelectItem>
                  <SelectItem value="UNISEX">Unisex</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="gd-field">
              <Label htmlFor="product-concentration">Concentration</Label>
              <Input
                className="gd-input"
                disabled={submitting}
                id="product-concentration"
                maxLength={40}
                onChange={(event) => setConcentration(event.target.value)}
                placeholder="EDP"
                required
                value={concentration}
              />
            </div>

            <div className="gd-field gd-field-full">
              <Label htmlFor="product-description">Description</Label>
              <Textarea
                className="gd-textarea"
                disabled={submitting}
                id="product-description"
                maxLength={2000}
                onChange={(event) => setDescription(event.target.value)}
                placeholder="Short story and scent character shown on the product page."
                rows={3}
                value={description}
              />
            </div>

            <div className="gd-field gd-field-full">
              <label className="gd-check-pill w-fit" data-checked={isActive}>
                <Checkbox
                  checked={isActive}
                  disabled={submitting}
                  onCheckedChange={(checked) => setIsActive(checked === true)}
                />
                <span>Active perfume (visible for sale)</span>
              </label>
            </div>
          </div>
        </section>

        <section className="gd-panel" data-gd-enter>
          <header className="gd-panel-head">
            <div>
              <h2>Scent notes, performance & occasions</h2>
              <p>Tag notes for each layer and pick matching seasons and occasions.</p>
            </div>
          </header>

          <div className="gd-form-stack">
            <div className="gd-form-grid-3">
              <NotesTagInput
                disabled={submitting}
                label="Top notes"
                onChange={setTopNotes}
                placeholder="e.g. Bergamot, Pepper"
                values={topNotes}
              />
              <NotesTagInput
                disabled={submitting}
                label="Heart notes"
                onChange={setHeartNotes}
                placeholder="e.g. Lavender, Geranium"
                values={heartNotes}
              />
              <NotesTagInput
                disabled={submitting}
                label="Base notes"
                onChange={setBaseNotes}
                placeholder="e.g. Ambroxan, Cedar"
                values={baseNotes}
              />
            </div>

            <div className="gd-form-grid">
              <div className="gd-field">
                <Label htmlFor="product-longevity">Longevity</Label>
                <Input
                  className="gd-input"
                  disabled={submitting}
                  id="product-longevity"
                  maxLength={80}
                  onChange={(event) => setLongevity(event.target.value)}
                  placeholder="e.g. 7–9 hours"
                  value={longevity}
                />
              </div>

              <div className="gd-field">
                <Label htmlFor="product-projection">Projection</Label>
                <Input
                  className="gd-input"
                  disabled={submitting}
                  id="product-projection"
                  maxLength={80}
                  onChange={(event) => setProjection(event.target.value)}
                  placeholder="e.g. Moderate to strong"
                  value={projection}
                />
              </div>
            </div>

            <div className="gd-field">
              <span className="gd-field-label">Seasons</span>
              <div className="gd-check-grid">
                {defaults.seasons.map((season) => {
                  const checked = seasons.includes(season);
                  return (
                    <label
                      className="gd-check-pill"
                      data-checked={checked}
                      key={season}
                    >
                      <Checkbox
                        checked={checked}
                        disabled={submitting}
                        onCheckedChange={() =>
                          togglePreset(seasons, setSeasons, season)
                        }
                      />
                      <span>{season}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="gd-field">
              <span className="gd-field-label">Occasions</span>
              <div className="gd-check-grid">
                {defaults.occasions.map((occasion) => {
                  const checked = occasions.includes(occasion);
                  return (
                    <label
                      className="gd-check-pill"
                      data-checked={checked}
                      key={occasion}
                    >
                      <Checkbox
                        checked={checked}
                        disabled={submitting}
                        onCheckedChange={() =>
                          togglePreset(occasions, setOccasions, occasion)
                        }
                      />
                      <span>{occasion}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        <section className="gd-panel" data-gd-enter>
          <header className="gd-panel-head">
            <div>
              <h2>Sizes & pricing (৳)</h2>
              <p>
                Whole taka amounts. Cost is owner-only and never exposed
                publicly. Stock is managed in Stock.
              </p>
            </div>
          </header>

          <div className="gd-variant-list">
            {variants.map((row) => (
              <div
                className="gd-variant-row"
                data-inactive={!row.isActive}
                key={row.sizeType}
              >
                <div className="gd-field">
                  <span className="gd-field-label">Size availability</span>
                  <label className="gd-variant-toggle cursor-pointer">
                    <Checkbox
                      checked={row.isActive}
                      disabled={submitting}
                      onCheckedChange={(checked) =>
                        updateVariant(row.sizeType, {
                          isActive: checked === true,
                        })
                      }
                    />
                    <div>
                      <strong className="block text-xs font-bold">
                        {row.sizeLabel}
                      </strong>
                      {mode === "edit" ? (
                        <span className="gd-field-hint">
                          Stock: {row.stockOnHand} on hand ({row.stockReserved}{" "}
                          reserved)
                        </span>
                      ) : (
                        <span className="gd-field-hint">
                          {row.isActive ? "Enabled" : "Hidden from sale"}
                        </span>
                      )}
                    </div>
                  </label>
                </div>

                <div className="gd-field">
                  <Label htmlFor={`price-${row.sizeType}`}>Price (৳)</Label>
                  <Input
                    className="gd-input"
                    disabled={submitting}
                    id={`price-${row.sizeType}`}
                    inputMode="numeric"
                    onChange={(event) =>
                      updateVariant(row.sizeType, {
                        priceText: event.target.value,
                      })
                    }
                    pattern="[0-9]*"
                    required
                    type="text"
                    value={row.priceText}
                  />
                </div>

                <div className="gd-field">
                  <Label htmlFor={`cost-${row.sizeType}`}>
                    Cost (৳, optional)
                  </Label>
                  <Input
                    className="gd-input"
                    disabled={submitting}
                    id={`cost-${row.sizeType}`}
                    inputMode="numeric"
                    onChange={(event) =>
                      updateVariant(row.sizeType, {
                        costText: event.target.value,
                      })
                    }
                    placeholder="Optional"
                    type="text"
                    value={row.costText}
                  />
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="gd-panel" data-gd-enter>
          <header className="gd-panel-head">
            <div>
              <h2>Photos</h2>
              <p>First photo is used as the product cover image.</p>
            </div>
          </header>

          <PhotoUploadPicker
            disabled={submitting}
            maxPhotos={defaults.maxPhotos}
            onChange={setImageUrls}
            onUploadingChange={setPhotoUploading}
            urls={imageUrls}
          />
        </section>

        <div className="gd-form-footer">
          <Link className="gd-secondary" href="/admin/products">
            Cancel
          </Link>
          <Button
            className="gd-primary"
            disabled={submitting || photoUploading}
            type="submit"
          >
            {submitting ? (
              <>
                <Loader2 aria-hidden="true" className="size-4 animate-spin" />
                Saving…
              </>
            ) : (
              <>
                <Save aria-hidden="true" className="size-4" />
                {mode === "create" ? "Create perfume" : "Save changes"}
              </>
            )}
          </Button>
        </div>
      </form>
    </>
  );
}
