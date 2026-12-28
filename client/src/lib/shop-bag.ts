import type {
  PublicProduct,
  PublicProductListResponse,
  PublicProductVariant,
  PublicVariantSize,
} from "./public-products";

export const SHOP_BAG_STORAGE_KEY = "la-esperanza:bag:v1";
export const MAX_BAG_ITEM_QTY = 20;

export interface BagEntry {
  variantId: string;
  quantity: number;
}

export interface SyncedBagItem {
  variantId: string;
  quantity: number;
  productId: string | null;
  productName: string;
  productSlug: string | null;
  sizeLabel: string;
  sizeType: PublicVariantSize | null;
  unitPriceBdt: number;
  lineTotalBdt: number;
  imageUrl: string | null;
  inStock: boolean;
  unavailableReason: string | null;
}

export function clampBagQuantity(value: number): number {
  if (!Number.isFinite(value)) return 1;
  const rounded = Math.trunc(value);
  if (rounded < 1) return 1;
  if (rounded > MAX_BAG_ITEM_QTY) return MAX_BAG_ITEM_QTY;
  return rounded;
}

/**
 * Parses stored bag JSON defensively: ignores malformed JSON or invalid
 * structures, enforces positive integer quantities, deduplicates variantIds,
 * and caps each line at MAX_BAG_ITEM_QTY.
 */
export function parseStoredBag(raw: string | null): BagEntry[] {
  if (!raw) return [];

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }

  if (!Array.isArray(parsed)) return [];

  const merged = new Map<string, number>();

  for (const item of parsed) {
    if (typeof item !== "object" || item === null) continue;
    const record = item as Record<string, unknown>;
    const variantId =
      typeof record.variantId === "string" ? record.variantId.trim() : "";
    const quantity = record.quantity;

    if (!variantId || variantId.length > 80) continue;
    if (
      typeof quantity !== "number" ||
      !Number.isInteger(quantity) ||
      quantity < 1
    ) {
      continue;
    }

    const nextQty = clampBagQuantity((merged.get(variantId) ?? 0) + quantity);
    merged.set(variantId, nextQty);
  }

  return Array.from(merged.entries()).map(([variantId, quantity]) => ({
    variantId,
    quantity,
  }));
}

export function readStoredBag(): BagEntry[] {
  if (typeof window === "undefined") return [];
  try {
    return parseStoredBag(window.localStorage.getItem(SHOP_BAG_STORAGE_KEY));
  } catch {
    return [];
  }
}

export function writeStoredBag(entries: BagEntry[]): void {
  if (typeof window === "undefined") return;
  try {
    if (entries.length === 0) {
      window.localStorage.removeItem(SHOP_BAG_STORAGE_KEY);
      return;
    }
    window.localStorage.setItem(SHOP_BAG_STORAGE_KEY, JSON.stringify(entries));
  } catch {
    // Ignore storage errors (private browsing or quota limits).
  }
}

function isValidCatalogPayload(
  payload: unknown,
): payload is PublicProductListResponse {
  if (typeof payload !== "object" || payload === null) return false;
  const record = payload as Record<string, unknown>;
  return (
    Array.isArray(record.items) &&
    typeof record.totalPages === "number" &&
    Number.isInteger(record.totalPages)
  );
}

/**
 * Fetches live active products from /api/products (never cached) so checkout
 * displays current server prices and stock availability.
 */
export async function fetchLivePublicProducts(
  signal?: AbortSignal,
): Promise<PublicProduct[]> {
  const allProducts: PublicProduct[] = [];
  const maxPages = 10;

  for (let page = 1; page <= maxPages; page += 1) {
    const res = await fetch(`/api/products?page=${page}&pageSize=50`, {
      method: "GET",
      cache: "no-store",
      signal,
    });

    if (!res.ok) {
      throw new Error(`Could not load live catalog (${res.status}).`);
    }

    const payload: unknown = await res.json();
    if (!isValidCatalogPayload(payload)) {
      throw new Error("Live catalog returned an invalid response.");
    }

    allProducts.push(...payload.items);

    if (page >= payload.totalPages) {
      break;
    }
  }

  return allProducts;
}

export function syncBagWithCatalog(
  entries: BagEntry[],
  catalog: PublicProduct[],
): SyncedBagItem[] {
  const variantLookup = new Map<
    string,
    { product: PublicProduct; variant: PublicProductVariant }
  >();

  for (const product of catalog) {
    for (const variant of product.variants) {
      variantLookup.set(variant.id, { product, variant });
    }
  }

  return entries.map((entry) => {
    const match = variantLookup.get(entry.variantId);
    if (!match) {
      return {
        variantId: entry.variantId,
        quantity: entry.quantity,
        productId: null,
        productName: "Unavailable fragrance",
        productSlug: null,
        sizeLabel: "Removed or inactive",
        sizeType: null,
        unitPriceBdt: 0,
        lineTotalBdt: 0,
        imageUrl: null,
        inStock: false,
        unavailableReason: "This size is no longer available. Please remove it.",
      };
    }

    const { product, variant } = match;
    const unitPriceBdt = variant.priceBdt;

    return {
      variantId: entry.variantId,
      quantity: entry.quantity,
      productId: product.id,
      productName: product.name,
      productSlug: product.slug,
      sizeLabel: variant.sizeLabel,
      sizeType: variant.sizeType,
      unitPriceBdt,
      lineTotalBdt: unitPriceBdt * entry.quantity,
      imageUrl: product.imageUrls[0] ?? null,
      inStock: variant.inStock,
      unavailableReason: variant.inStock
        ? null
        : "Currently out of stock. Remove to continue.",
    };
  });
}
