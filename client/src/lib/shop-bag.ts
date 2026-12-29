import type { PublicCheckoutPromoSettings } from "./public-checkout-settings";
import type {
  PublicProduct,
  PublicProductListResponse,
  PublicProductVariant,
  PublicVariantSize,
} from "./public-products";

export const SHOP_BAG_STORAGE_KEY = "la-esperanza:bag:v1";
export const MAX_BAG_ITEM_QTY = 20;
export const MAX_BAG_BUNDLES = 10;
export const MAX_FREE_TESTERS = 20;

export type BagBundleType = "PICK_3_15ML" | "PICK_3_30ML";

export interface BagEntry {
  variantId: string;
  quantity: number;
}

export interface BagBundleEntry {
  id: string;
  bundleType: BagBundleType;
  variantIds: [string, string, string];
}

export interface ShopBagState {
  items: BagEntry[];
  bundles: BagBundleEntry[];
  freeTesters: BagEntry[];
}

export const EMPTY_SHOP_BAG_STATE: ShopBagState = {
  items: [],
  bundles: [],
  freeTesters: [],
};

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

export interface SyncedBundleSlotGroup {
  variantId: string;
  productName: string;
  sizeLabel: string;
  quantity: number;
  imageUrl: string | null;
  inStock: boolean;
}

export interface SyncedBagBundle {
  id: string;
  bundleType: BagBundleType;
  bundleTitle: string;
  bundlePriceBdt: number;
  regularPriceBdt: number;
  savingsBdt: number;
  groupedSlots: SyncedBundleSlotGroup[];
  summaryText: string;
  inStock: boolean;
  unavailableReason: string | null;
}

export interface SyncedFreeTester {
  variantId: string;
  quantity: number;
  productName: string;
  sizeLabel: string;
  imageUrl: string | null;
  inStock: boolean;
  unavailableReason: string | null;
}

export interface BagPromoPreview {
  paidBottleCount: number;
  paidTesterCount: number;
  qualifying15mlCount: number;
  eligibleFreeTesters: number;
  selectedFreeTestersCount: number;
  bottlesNeededForNextFreeTester: number | null;
  standaloneTesterShortfall: number;
}

export function clampBagQuantity(value: number): number {
  if (!Number.isFinite(value)) return 1;
  const rounded = Math.trunc(value);
  if (rounded < 1) return 1;
  if (rounded > MAX_BAG_ITEM_QTY) return MAX_BAG_ITEM_QTY;
  return rounded;
}

function parseEntryArray(raw: unknown, maxQty: number): BagEntry[] {
  if (!Array.isArray(raw)) return [];
  const merged = new Map<string, number>();

  for (const item of raw) {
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

    const nextQty = Math.min(maxQty, (merged.get(variantId) ?? 0) + quantity);
    merged.set(variantId, nextQty);
  }

  return Array.from(merged.entries()).map(([variantId, quantity]) => ({
    variantId,
    quantity,
  }));
}

function parseBundleArray(raw: unknown): BagBundleEntry[] {
  if (!Array.isArray(raw)) return [];
  const result: BagBundleEntry[] = [];
  const seenIds = new Set<string>();

  for (const item of raw) {
    if (result.length >= MAX_BAG_BUNDLES) break;
    if (typeof item !== "object" || item === null) continue;
    const record = item as Record<string, unknown>;
    const bundleType = record.bundleType;
    if (bundleType !== "PICK_3_15ML" && bundleType !== "PICK_3_30ML") {
      continue;
    }

    if (!Array.isArray(record.variantIds) || record.variantIds.length !== 3) {
      continue;
    }
    const cleanSlots: string[] = [];
    let validSlots = true;
    for (const slot of record.variantIds) {
      if (typeof slot !== "string") {
        validSlots = false;
        break;
      }
      const trimmed = slot.trim();
      if (!trimmed || trimmed.length > 80) {
        validSlots = false;
        break;
      }
      cleanSlots.push(trimmed);
    }
    if (!validSlots || cleanSlots.length !== 3) continue;

    const rawId = typeof record.id === "string" ? record.id.trim() : "";
    const id =
      rawId && rawId.length <= 80 && !seenIds.has(rawId)
        ? rawId
        : `bundle-${result.length + 1}-${cleanSlots.join("-")}`;
    seenIds.add(id);

    result.push({
      id,
      bundleType,
      variantIds: [cleanSlots[0]!, cleanSlots[1]!, cleanSlots[2]!],
    });
  }

  return result;
}

/**
 * Defensively parses stored bag JSON. Migrates legacy v1 BagEntry[] arrays
 * cleanly into v2 ShopBagState { items, bundles, freeTesters }.
 */
export function parseStoredBagState(raw: string | null): ShopBagState {
  if (!raw) return { ...EMPTY_SHOP_BAG_STATE };

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ...EMPTY_SHOP_BAG_STATE };
  }

  // Legacy v1 format: plain array of BagEntry
  if (Array.isArray(parsed)) {
    return {
      items: parseEntryArray(parsed, MAX_BAG_ITEM_QTY),
      bundles: [],
      freeTesters: [],
    };
  }

  if (typeof parsed !== "object" || parsed === null) {
    return { ...EMPTY_SHOP_BAG_STATE };
  }

  const record = parsed as Record<string, unknown>;
  return {
    items: parseEntryArray(record.items, MAX_BAG_ITEM_QTY),
    bundles: parseBundleArray(record.bundles),
    freeTesters: parseEntryArray(record.freeTesters, MAX_FREE_TESTERS),
  };
}

export function readStoredBagState(): ShopBagState {
  if (typeof window === "undefined") return { ...EMPTY_SHOP_BAG_STATE };
  try {
    return parseStoredBagState(
      window.localStorage.getItem(SHOP_BAG_STORAGE_KEY),
    );
  } catch {
    return { ...EMPTY_SHOP_BAG_STATE };
  }
}

export function writeStoredBagState(state: ShopBagState): void {
  if (typeof window === "undefined") return;
  try {
    if (
      state.items.length === 0 &&
      state.bundles.length === 0 &&
      state.freeTesters.length === 0
    ) {
      window.localStorage.removeItem(SHOP_BAG_STORAGE_KEY);
      return;
    }
    window.localStorage.setItem(
      SHOP_BAG_STORAGE_KEY,
      JSON.stringify({
        v: 2,
        items: state.items,
        bundles: state.bundles,
        freeTesters: state.freeTesters,
      }),
    );
  } catch {
    // Ignore storage errors (private browsing or quota limits).
  }
}

export function trimFreeTestersToCap(
  freeTesters: BagEntry[],
  cap: number,
): BagEntry[] {
  const safeCap = Math.max(0, Math.trunc(cap));
  if (safeCap === 0) return [];
  let remaining = safeCap;
  const trimmed: BagEntry[] = [];

  for (const entry of freeTesters) {
    if (remaining <= 0) break;
    const take = Math.min(entry.quantity, remaining);
    if (take > 0) {
      trimmed.push({ variantId: entry.variantId, quantity: take });
      remaining -= take;
    }
  }

  return trimmed;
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

function buildVariantLookup(catalog: PublicProduct[]) {
  const variantLookup = new Map<
    string,
    { product: PublicProduct; variant: PublicProductVariant }
  >();

  for (const product of catalog) {
    for (const variant of product.variants) {
      variantLookup.set(variant.id, { product, variant });
    }
  }
  return variantLookup;
}

export function syncBagWithCatalog(
  entries: BagEntry[],
  catalog: PublicProduct[],
): SyncedBagItem[] {
  const variantLookup = buildVariantLookup(catalog);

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

export function syncBagBundlesWithCatalog(
  bundles: BagBundleEntry[],
  catalog: PublicProduct[],
  promos: PublicCheckoutPromoSettings,
): SyncedBagBundle[] {
  const variantLookup = buildVariantLookup(catalog);

  return bundles.map((bundle) => {
    const expectedSize: PublicVariantSize =
      bundle.bundleType === "PICK_3_15ML" ? "BOTTLE_15ML" : "BOTTLE_30ML";
    const bundleTitle =
      bundle.bundleType === "PICK_3_15ML"
        ? "Pick any 3 (15 ml)"
        : "Pick any 3 (30 ml)";
    const bundlePriceBdt =
      bundle.bundleType === "PICK_3_15ML"
        ? promos.bundle3x15mlPriceBdt
        : promos.bundle3x30mlPriceBdt;

    const groupMap = new Map<string, SyncedBundleSlotGroup>();
    let regularPriceBdt = 0;
    let allInStock = true;
    const unavailableNames: string[] = [];

    for (const variantId of bundle.variantIds) {
      const match = variantLookup.get(variantId);
      if (!match || match.variant.sizeType !== expectedSize) {
        allInStock = false;
        unavailableNames.push("an unavailable scent");
        const existing = groupMap.get(variantId);
        if (existing) {
          existing.quantity += 1;
        } else {
          groupMap.set(variantId, {
            variantId,
            productName: "Unavailable fragrance",
            sizeLabel: expectedSize === "BOTTLE_15ML" ? "15 ml" : "30 ml",
            quantity: 1,
            imageUrl: null,
            inStock: false,
          });
        }
        continue;
      }

      const { product, variant } = match;
      regularPriceBdt += variant.priceBdt;

      if (!variant.inStock) {
        allInStock = false;
        if (!unavailableNames.includes(product.name)) {
          unavailableNames.push(product.name);
        }
      }

      const existing = groupMap.get(variantId);
      if (existing) {
        existing.quantity += 1;
      } else {
        groupMap.set(variantId, {
          variantId,
          productName: product.name,
          sizeLabel: variant.sizeLabel,
          quantity: 1,
          imageUrl: product.imageUrls[0] ?? null,
          inStock: variant.inStock,
        });
      }
    }

    const groupedSlots = Array.from(groupMap.values());
    const summaryText = groupedSlots
      .map((slot) => `${slot.quantity}× ${slot.productName}`)
      .join(", ");

    const savingsBdt =
      allInStock && regularPriceBdt > bundlePriceBdt
        ? regularPriceBdt - bundlePriceBdt
        : 0;

    return {
      id: bundle.id,
      bundleType: bundle.bundleType,
      bundleTitle,
      bundlePriceBdt,
      regularPriceBdt,
      savingsBdt,
      groupedSlots,
      summaryText,
      inStock: allInStock,
      unavailableReason: allInStock
        ? null
        : `${unavailableNames.join(", ")} ${unavailableNames.length === 1 ? "is" : "are"} currently unavailable. Remove or rebuild this bundle to continue.`,
    };
  });
}

export function syncFreeTestersWithCatalog(
  freeTesters: BagEntry[],
  catalog: PublicProduct[],
): SyncedFreeTester[] {
  const variantLookup = buildVariantLookup(catalog);

  return freeTesters.map((entry) => {
    const match = variantLookup.get(entry.variantId);
    if (!match || match.variant.sizeType !== "TESTER_1_5ML") {
      return {
        variantId: entry.variantId,
        quantity: entry.quantity,
        productName: "Unavailable tester",
        sizeLabel: "1.5 ml",
        imageUrl: null,
        inStock: false,
        unavailableReason: "This tester is no longer available. Swap or remove it.",
      };
    }

    const { product, variant } = match;
    return {
      variantId: entry.variantId,
      quantity: entry.quantity,
      productName: product.name,
      sizeLabel: variant.sizeLabel,
      imageUrl: product.imageUrls[0] ?? null,
      inStock: variant.inStock,
      unavailableReason: variant.inStock
        ? null
        : "Currently out of stock. Swap or remove to continue.",
    };
  });
}

export function computeBagPromoPreview(params: {
  syncedItems: SyncedBagItem[];
  syncedBundles: SyncedBagBundle[];
  freeTesters: BagEntry[];
  promos: PublicCheckoutPromoSettings;
}): BagPromoPreview {
  const { syncedItems, syncedBundles, freeTesters, promos } = params;

  let paidBottleCount = syncedBundles.length * 3;
  let paidTesterCount = 0;
  let qualifying15mlCount = 0;

  for (const item of syncedItems) {
    if (!item.inStock) continue;
    if (item.sizeType === "TESTER_1_5ML") {
      paidTesterCount += item.quantity;
    } else if (item.sizeType !== null) {
      paidBottleCount += item.quantity;
      if (item.sizeType === "BOTTLE_15ML") {
        qualifying15mlCount += item.quantity;
      }
    }
  }

  for (const bundle of syncedBundles) {
    if (!bundle.inStock) continue;
    if (
      bundle.bundleType === "PICK_3_15ML" &&
      promos.freeTesterAppliesToBundle
    ) {
      qualifying15mlCount += 3;
    }
  }

  const eligibleFreeTesters =
    promos.freeTesterOn3x15mlEnabled && promos.freeTesterEvery15mlCount > 0
      ? Math.floor(qualifying15mlCount / promos.freeTesterEvery15mlCount)
      : 0;

  const selectedFreeTestersCount = freeTesters.reduce(
    (sum, item) => sum + item.quantity,
    0,
  );

  let bottlesNeededForNextFreeTester: number | null = null;
  if (
    promos.freeTesterOn3x15mlEnabled &&
    promos.freeTesterEvery15mlCount > 0 &&
    qualifying15mlCount > 0
  ) {
    const remainder = qualifying15mlCount % promos.freeTesterEvery15mlCount;
    if (remainder > 0) {
      bottlesNeededForNextFreeTester =
        promos.freeTesterEvery15mlCount - remainder;
    }
  }

  const standaloneTesterShortfall =
    paidBottleCount === 0 &&
    paidTesterCount > 0 &&
    paidTesterCount < promos.minStandaloneTesters
      ? promos.minStandaloneTesters - paidTesterCount
      : 0;

  return {
    paidBottleCount,
    paidTesterCount,
    qualifying15mlCount,
    eligibleFreeTesters,
    selectedFreeTestersCount,
    bottlesNeededForNextFreeTester,
    standaloneTesterShortfall,
  };
}
