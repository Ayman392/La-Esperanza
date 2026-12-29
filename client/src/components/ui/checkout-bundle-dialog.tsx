"use client";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import type { PublicCheckoutPromoSettings } from "@/lib/public-checkout-settings";
import { formatBdt, type PublicProduct } from "@/lib/public-products";
import {
  MAX_BAG_BUNDLES,
  type BagBundleType,
} from "@/lib/shop-bag";
import { cn } from "@/lib/utils";
import { AlertTriangle, Gift, Loader2, PackagePlus, Sparkles, X } from "lucide-react";
import { useMemo, useState } from "react";

interface VariantOption {
  variantId: string;
  productName: string;
  inspiredBy: string;
  sizeLabel: string;
  priceBdt: number;
}

interface CheckoutBundleDialogProps {
  open: boolean;
  initialBundleType: BagBundleType;
  catalog: PublicProduct[];
  catalogLoading: boolean;
  catalogError: string | null;
  promos: PublicCheckoutPromoSettings;
  existingBundleCount: number;
  onRetryCatalog: () => void;
  onClose: () => void;
  onAddBundle: (
    bundleType: BagBundleType,
    variantIds: [string, string, string],
  ) => void;
}

export function CheckoutBundleDialog({
  open,
  initialBundleType,
  catalog,
  catalogLoading,
  catalogError,
  promos,
  existingBundleCount,
  onRetryCatalog,
  onClose,
  onAddBundle,
}: CheckoutBundleDialogProps) {
  const [bundleTypeOverride, setBundleTypeOverride] =
    useState<BagBundleType | null>(null);
  const [selectedSlots, setSelectedSlots] = useState<[string, string, string]>([
    "",
    "",
    "",
  ]);

  const bundleType = bundleTypeOverride ?? initialBundleType;

  const optionsByType = useMemo(() => {
    const bottle15: VariantOption[] = [];
    const bottle30: VariantOption[] = [];

    for (const product of catalog) {
      for (const variant of product.variants) {
        if (!variant.inStock) continue;
        const opt: VariantOption = {
          variantId: variant.id,
          productName: product.name,
          inspiredBy: product.inspiredBy,
          sizeLabel: variant.sizeLabel,
          priceBdt: variant.priceBdt,
        };
        if (variant.sizeType === "BOTTLE_15ML") {
          bottle15.push(opt);
        } else if (variant.sizeType === "BOTTLE_30ML") {
          bottle30.push(opt);
        }
      }
    }

    return {
      PICK_3_15ML: bottle15,
      PICK_3_30ML: bottle30,
    };
  }, [catalog]);

  const activeOptions = optionsByType[bundleType];

  const optionById = useMemo(
    () => new Map(activeOptions.map((opt) => [opt.variantId, opt])),
    [activeOptions],
  );

  // Derive valid default in-stock selections without mutating state in an effect
  const resolvedSlots = useMemo<[string, string, string]>(() => {
    if (activeOptions.length === 0) {
      return ["", "", ""];
    }
    const pick = (idx: 0 | 1 | 2): string => {
      const current = selectedSlots[idx];
      if (current && optionById.has(current)) return current;
      return activeOptions[idx % activeOptions.length]?.variantId ?? "";
    };
    return [pick(0), pick(1), pick(2)];
  }, [activeOptions, optionById, selectedSlots]);

  const bundlePriceBdt =
    bundleType === "PICK_3_15ML"
      ? promos.bundle3x15mlPriceBdt
      : promos.bundle3x30mlPriceBdt;

  const { regularTotalBdt, savingsBdt, groupedSummary, allSelectedValid } =
    useMemo(() => {
      let regular = 0;
      let valid = true;
      const counts = new Map<string, { name: string; count: number }>();

      for (const id of resolvedSlots) {
        const opt = optionById.get(id);
        if (!opt) {
          valid = false;
          continue;
        }
        regular += opt.priceBdt;
        const prev = counts.get(opt.variantId);
        if (prev) {
          prev.count += 1;
        } else {
          counts.set(opt.variantId, { name: opt.productName, count: 1 });
        }
      }

      const summary = Array.from(counts.values())
        .map((entry) => `${entry.count}× ${entry.name}`)
        .join(", ");

      const savings =
        valid && regular > bundlePriceBdt ? regular - bundlePriceBdt : 0;

      return {
        regularTotalBdt: regular,
        savingsBdt: savings,
        groupedSummary: summary,
        allSelectedValid: valid,
      };
    }, [resolvedSlots, optionById, bundlePriceBdt]);

  const includedFreeTesters =
    bundleType === "PICK_3_15ML" &&
    promos.freeTesterOn3x15mlEnabled &&
    promos.freeTesterAppliesToBundle &&
    promos.freeTesterEvery15mlCount > 0
      ? Math.floor(3 / promos.freeTesterEvery15mlCount)
      : 0;

  const atBundleLimit = existingBundleCount >= MAX_BAG_BUNDLES;

  function handleSelectBundleType(nextType: BagBundleType) {
    setBundleTypeOverride(nextType);
    setSelectedSlots(["", "", ""]);
  }

  function handleSlotChange(slotIndex: 0 | 1 | 2, nextVariantId: string) {
    const next: [string, string, string] = [
      resolvedSlots[0],
      resolvedSlots[1],
      resolvedSlots[2],
    ];
    next[slotIndex] = nextVariantId;
    setSelectedSlots(next);
  }

  function handleCloseDialog() {
    setBundleTypeOverride(null);
    setSelectedSlots(["", "", ""]);
    onClose();
  }

  function handleConfirm() {
    if (!allSelectedValid || atBundleLimit) return;
    onAddBundle(bundleType, resolvedSlots);
    handleCloseDialog();
  }

  return (
    <Sheet
      onOpenChange={(nextOpen) => {
        if (!nextOpen) handleCloseDialog();
      }}
      open={open}
    >
      <SheetContent
        className="le-checkout flex h-full w-full flex-col gap-0 border-l border-border bg-[var(--co-card)] p-0 text-foreground sm:w-full sm:max-w-lg"
        showCloseButton={false}
        side="right"
      >
        <SheetHeader className="relative border-b border-border px-6 pt-6 pr-14 pb-4">
          <SheetTitle className="flex items-center gap-2 font-serif text-2xl font-semibold text-foreground">
            <PackagePlus aria-hidden="true" className="size-5 text-primary" />
            Build Pick any 3 Bundle
          </SheetTitle>
          <SheetDescription className="text-sm text-muted-foreground">
            Choose any 3 in-stock fragrances of the same size — you can mix
            scents or repeat your favorites.
          </SheetDescription>
          <button
            aria-label="Close bundle builder"
            className="absolute top-4 right-4 inline-flex size-9 items-center justify-center rounded-lg border border-border bg-transparent text-foreground transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            onClick={handleCloseDialog}
            type="button"
          >
            <X aria-hidden="true" className="size-4" />
          </button>
        </SheetHeader>

        <div className="flex flex-1 flex-col gap-5 overflow-y-auto px-6 py-5">
          {/* Bundle Size Toggle */}
          <div className="flex flex-col gap-2.5">
            <Label className="text-foreground">Choose Bottle Size</Label>
            <div
              aria-label="Bundle bottle size"
              className="grid grid-cols-2 gap-3"
              role="radiogroup"
            >
              {(
                [
                  {
                    type: "PICK_3_15ML" as const,
                    title: "3 × 15 ml",
                    price: promos.bundle3x15mlPriceBdt,
                    count: optionsByType.PICK_3_15ML.length,
                  },
                  {
                    type: "PICK_3_30ML" as const,
                    title: "3 × 30 ml",
                    price: promos.bundle3x30mlPriceBdt,
                    count: optionsByType.PICK_3_30ML.length,
                  },
                ] as const
              ).map((opt) => {
                const selected = bundleType === opt.type;
                return (
                  <button
                    aria-checked={selected}
                    className={cn(
                      "le-checkout-option flex flex-col gap-1 rounded-lg border p-3.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
                    )}
                    data-selected={selected ? "true" : "false"}
                    key={opt.type}
                    onClick={() => handleSelectBundleType(opt.type)}
                    role="radio"
                    type="button"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-foreground">
                        {opt.title}
                      </span>
                      <span className="text-sm font-bold tabular-nums text-primary">
                        {formatBdt(opt.price)}
                      </span>
                    </div>
                    <span className="text-xs text-muted-foreground">
                      {opt.count > 0
                        ? `${opt.count} ${opt.count === 1 ? "scent" : "scents"} in stock`
                        : "Out of stock"}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {includedFreeTesters >= 1 ? (
            <div className="le-checkout-summary-box flex items-center gap-2.5 rounded-lg border border-primary/40 px-3.5 py-2.5 text-xs text-foreground">
              <Gift aria-hidden="true" className="size-4 shrink-0 text-primary" />
              <span>
                <strong className="font-semibold text-primary">
                  +{includedFreeTesters} Free 1.5 ml{" "}
                  {includedFreeTesters === 1 ? "tester" : "testers"} included
                </strong>{" "}
                — pick your tester scent in the Order Summary after adding.
              </span>
            </div>
          ) : null}

          {catalogLoading ? (
            <div
              className="le-checkout-summary-box flex items-center justify-center gap-2 rounded-lg border p-6 text-sm text-muted-foreground"
              role="status"
            >
              <Loader2 aria-hidden="true" className="size-4 animate-spin" />
              Loading live fragrances…
            </div>
          ) : catalogError ? (
            <div
              className="le-checkout-error-banner flex flex-col gap-3 rounded-lg border p-4 text-sm"
              role="alert"
            >
              <div className="flex items-start gap-2">
                <AlertTriangle
                  aria-hidden="true"
                  className="mt-0.5 size-4 shrink-0 text-[var(--co-error)]"
                />
                <span>{catalogError}</span>
              </div>
              <div>
                <Button
                  className="border-border bg-transparent text-foreground hover:bg-accent"
                  onClick={onRetryCatalog}
                  size="sm"
                  type="button"
                  variant="outline"
                >
                  Try again
                </Button>
              </div>
            </div>
          ) : activeOptions.length === 0 ? (
            <div
              className="le-checkout-summary-box flex items-start gap-2.5 rounded-lg border p-4 text-sm text-muted-foreground"
              role="status"
            >
              <AlertTriangle
                aria-hidden="true"
                className="mt-0.5 size-4 shrink-0 text-primary"
              />
              <span>
                No {bundleType === "PICK_3_15ML" ? "15 ml" : "30 ml"} bottles
                are currently in stock for this bundle. Try switching to the
                other size or check back soon.
              </span>
            </div>
          ) : (
            /* 3 Scent Selectors */
            <div className="flex flex-col gap-4">
              {([0, 1, 2] as const).map((slotIndex) => (
                <div className="flex flex-col gap-1.5" key={slotIndex}>
                  <Label
                    className="text-foreground"
                    htmlFor={`bundle-slot-${slotIndex}`}
                  >
                    Bottle {slotIndex + 1}
                  </Label>
                  <Select
                    onValueChange={(val) => handleSlotChange(slotIndex, val)}
                    value={resolvedSlots[slotIndex]}
                  >
                    <SelectTrigger
                      className="le-checkout-select-trigger h-11 w-full text-sm"
                      id={`bundle-slot-${slotIndex}`}
                    >
                      <SelectValue placeholder="Choose a fragrance" />
                    </SelectTrigger>
                    <SelectContent
                      className="le-checkout-select-content z-[130] max-h-64"
                      position="popper"
                    >
                      {activeOptions.map((opt) => (
                        <SelectItem key={opt.variantId} value={opt.variantId}>
                          {opt.productName} · {opt.sizeLabel} (
                          {formatBdt(opt.priceBdt)})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              ))}

              {/* Live Bundle Preview */}
              {allSelectedValid ? (
                <div className="le-checkout-summary-box flex flex-col gap-2 rounded-lg border p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                      Your Selection
                    </span>
                    {savingsBdt > 0 ? (
                      <Badge
                        className="border border-primary/50 bg-secondary text-xs font-semibold text-primary"
                        variant="secondary"
                      >
                        <Sparkles aria-hidden="true" className="mr-1 size-3" />
                        Save {formatBdt(savingsBdt)}
                      </Badge>
                    ) : null}
                  </div>
                  <p className="text-sm font-medium text-foreground">
                    {groupedSummary}
                  </p>
                  <div className="flex items-baseline justify-between border-t border-border pt-2.5 text-sm">
                    <span className="text-muted-foreground">Bundle price</span>
                    <div className="flex items-baseline gap-2">
                      {savingsBdt > 0 ? (
                        <span className="text-xs text-muted-foreground line-through tabular-nums">
                          {formatBdt(regularTotalBdt)}
                        </span>
                      ) : null}
                      <span className="text-base font-bold tabular-nums text-primary">
                        {formatBdt(bundlePriceBdt)}
                      </span>
                    </div>
                  </div>
                </div>
              ) : null}

              {atBundleLimit ? (
                <p
                  className="le-checkout-error-text text-xs font-medium"
                  role="alert"
                >
                  You can add up to {MAX_BAG_BUNDLES} bundles per order.
                </p>
              ) : null}
            </div>
          )}
        </div>

        <div className="flex flex-row items-center justify-end gap-3 border-t border-border px-6 py-4">
          <Button
            className="border-border bg-transparent text-foreground hover:bg-accent hover:text-foreground"
            onClick={handleCloseDialog}
            type="button"
            variant="outline"
          >
            Cancel
          </Button>
          <Button
            disabled={!allSelectedValid || atBundleLimit || catalogLoading}
            onClick={handleConfirm}
            type="button"
          >
            <PackagePlus aria-hidden="true" className="size-4" />
            Add Bundle · {formatBdt(bundlePriceBdt)}
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
