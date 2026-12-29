import type {
  BundleType,
  DeliveryArea,
  StoreSettings,
  VariantSize,
} from "../generated/prisma/client.js";
import type {
  AdminDiscountInput,
  OrderBundleInput,
  OrderLineInput,
} from "./order-schemas.js";

export class OrderDomainError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: Record<string, unknown> | undefined;

  constructor(
    status: number,
    code: string,
    message: string,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export interface PricedVariantRecord {
  id: string;
  productId: string;
  sizeType: VariantSize;
  sizeLabel: string;
  priceBdt: number;
  costBdt: number | null;
  stockOnHand: number;
  stockReserved: number;
  isActive: boolean;
  productName: string;
  productIsActive: boolean;
}

export interface ComputedStandardLine {
  variantId: string;
  productNameSnapshot: string;
  sizeLabelSnapshot: string;
  quantity: number;
  unitPriceBdt: number;
  lineTotalBdt: number;
  unitCostBdt: number | null;
}

export interface ComputedBundle {
  bundleType: BundleType;
  bundleTitle: string;
  bundlePriceBdt: number;
  items: Array<{
    variantId: string;
    productNameSnapshot: string;
    sizeLabelSnapshot: string;
    quantity: number;
    unitCostBdt: number | null;
  }>;
}

export interface ComputedFreeTesterLine {
  variantId: string;
  productNameSnapshot: string;
  sizeLabelSnapshot: string;
  quantity: number;
  unitCostBdt: number | null;
}

export interface ComputedOrderPricing {
  standardItems: ComputedStandardLine[];
  bundles: ComputedBundle[];
  freeTesters: ComputedFreeTesterLine[];
  itemsSubtotalBdt: number;
  discountBdt: number;
  deliveryChargeBdt: number;
  totalBdt: number;
  advanceRequiredBdt: number;
  eligibleFreeTesters: number;
  aggregatedVariantQty: Map<string, number>;
  sortedVariantIds: string[];
}

export const BUNDLE_EXPECTED_SIZE: Record<BundleType, VariantSize> = {
  PICK_3_15ML: "BOTTLE_15ML",
  PICK_3_30ML: "BOTTLE_30ML",
};

export const BUNDLE_TITLE: Record<BundleType, string> = {
  PICK_3_15ML: "Pick any 3 (15 ml)",
  PICK_3_30ML: "Pick any 3 (30 ml)",
};

/**
 * Rounds percentage discounts strictly DOWN to the nearest whole taka (AGENTS.md).
 */
export function calculatePercentageDiscountBdt(
  subtotalBdt: number,
  percent: number,
): number {
  if (subtotalBdt <= 0 || percent <= 0) return 0;
  const clampedPercent = Math.min(100, Math.max(0, Math.trunc(percent)));
  return Math.floor((subtotalBdt * clampedPercent) / 100);
}

/**
 * Merges duplicate variantIds within a single line-item list while preserving
 * deterministic order.
 */
function mergeLineInputs(lines: OrderLineInput[]): OrderLineInput[] {
  const map = new Map<string, number>();
  for (const line of lines) {
    map.set(line.variantId, (map.get(line.variantId) ?? 0) + line.quantity);
  }
  return Array.from(map.entries()).map(([variantId, quantity]) => ({
    variantId,
    quantity,
  }));
}

/**
 * Collects and aggregates total requested quantity per variantId across items,
 * bundles, and freeTesters, and returns sorted variantIds for deadlock-free
 * SELECT ... FOR UPDATE locking.
 */
export function aggregateOrderVariantQuantities(params: {
  items: OrderLineInput[];
  bundles: OrderBundleInput[];
  freeTesters: OrderLineInput[];
}): {
  aggregatedVariantQty: Map<string, number>;
  sortedVariantIds: string[];
} {
  const aggregatedVariantQty = new Map<string, number>();

  const addQty = (variantId: string, quantity: number) => {
    aggregatedVariantQty.set(
      variantId,
      (aggregatedVariantQty.get(variantId) ?? 0) + quantity,
    );
  };

  for (const item of params.items) {
    addQty(item.variantId, item.quantity);
  }
  for (const bundle of params.bundles) {
    for (const item of bundle.items) {
      addQty(item.variantId, item.quantity);
    }
  }
  for (const tester of params.freeTesters) {
    addQty(tester.variantId, tester.quantity);
  }

  const sortedVariantIds = Array.from(aggregatedVariantQty.keys()).sort((a, b) =>
    a.localeCompare(b),
  );

  return { aggregatedVariantQty, sortedVariantIds };
}

export function computeOrderPricing(params: {
  items: OrderLineInput[];
  bundles: OrderBundleInput[];
  freeTesters: OrderLineInput[];
  deliveryArea: DeliveryArea;
  settings: StoreSettings;
  variantsById: Map<string, PricedVariantRecord>;
  enforceMinStandaloneTesters: boolean;
  discount?: AdminDiscountInput | undefined;
}): ComputedOrderPricing {
  const {
    deliveryArea,
    settings,
    variantsById,
    enforceMinStandaloneTesters,
    discount,
  } = params;

  const mergedStandardInputs = mergeLineInputs(params.items);
  const mergedFreeTesterInputs = mergeLineInputs(params.freeTesters);

  const requireActiveVariant = (variantId: string): PricedVariantRecord => {
    const variant = variantsById.get(variantId);
    if (!variant || !variant.isActive || !variant.productIsActive) {
      throw new OrderDomainError(
        400,
        "VARIANT_UNAVAILABLE",
        "One or more selected perfume sizes are unavailable.",
      );
    }
    return variant;
  };

  // 1. Standard items
  const standardItems: ComputedStandardLine[] = [];
  let standardSubtotalBdt = 0;
  let paidBottleCount = 0;
  let paidTesterCount = 0;
  let qualifying15mlCount = 0;

  for (const line of mergedStandardInputs) {
    const variant = requireActiveVariant(line.variantId);
    const unitPriceBdt = variant.priceBdt;
    const lineTotalBdt = unitPriceBdt * line.quantity;

    standardItems.push({
      variantId: variant.id,
      productNameSnapshot: variant.productName,
      sizeLabelSnapshot: variant.sizeLabel,
      quantity: line.quantity,
      unitPriceBdt,
      lineTotalBdt,
      unitCostBdt: variant.costBdt,
    });

    standardSubtotalBdt += lineTotalBdt;

    if (variant.sizeType === "TESTER_1_5ML") {
      paidTesterCount += line.quantity;
    } else {
      paidBottleCount += line.quantity;
      if (variant.sizeType === "BOTTLE_15ML") {
        qualifying15mlCount += line.quantity;
      }
    }
  }

  // 2. Bundles (Pick any 3)
  const bundles: ComputedBundle[] = [];
  let bundleSubtotalBdt = 0;

  for (const bundleInput of params.bundles) {
    const expectedSize = BUNDLE_EXPECTED_SIZE[bundleInput.bundleType];
    const mergedBundleItems = mergeLineInputs(bundleInput.items);
    const bundleTotalQty = mergedBundleItems.reduce(
      (sum, item) => sum + item.quantity,
      0,
    );

    if (bundleTotalQty !== 3) {
      throw new OrderDomainError(
        400,
        "INVALID_BUNDLE",
        "Each Pick any 3 bundle must contain exactly 3 bottles.",
      );
    }

    const computedItems = mergedBundleItems.map((item) => {
      const variant = requireActiveVariant(item.variantId);
      if (variant.sizeType !== expectedSize) {
        throw new OrderDomainError(
          400,
          "INVALID_BUNDLE_SIZE",
          `${BUNDLE_TITLE[bundleInput.bundleType]} only accepts ${expectedSize === "BOTTLE_15ML" ? "15 ml" : "30 ml"} bottles.`,
        );
      }

      return {
        variantId: variant.id,
        productNameSnapshot: variant.productName,
        sizeLabelSnapshot: variant.sizeLabel,
        quantity: item.quantity,
        unitCostBdt: variant.costBdt,
      };
    });

    const bundlePriceBdt =
      bundleInput.bundleType === "PICK_3_15ML"
        ? settings.bundle3x15mlPriceBdt
        : settings.bundle3x30mlPriceBdt;

    bundles.push({
      bundleType: bundleInput.bundleType,
      bundleTitle: BUNDLE_TITLE[bundleInput.bundleType],
      bundlePriceBdt,
      items: computedItems,
    });

    bundleSubtotalBdt += bundlePriceBdt;
    paidBottleCount += bundleTotalQty;

    if (
      bundleInput.bundleType === "PICK_3_15ML" &&
      settings.freeTesterAppliesToBundle
    ) {
      qualifying15mlCount += bundleTotalQty;
    }
  }

  // 3. Standalone tester minimum rule (strict on delivery orders; relaxed on QUICK_SALE)
  if (
    enforceMinStandaloneTesters &&
    paidBottleCount === 0 &&
    paidTesterCount > 0 &&
    paidTesterCount < settings.minStandaloneTesters
  ) {
    throw new OrderDomainError(
      400,
      "MIN_STANDALONE_TESTERS",
      `Testers ordered on their own require a minimum of ${settings.minStandaloneTesters} testers.`,
      { minStandaloneTesters: settings.minStandaloneTesters },
    );
  }

  // 4. Free 1.5 ml testers strictly from StoreSettings
  const eligibleFreeTesters =
    settings.freeTesterOn3x15mlEnabled && settings.freeTesterEvery15mlCount > 0
      ? Math.floor(qualifying15mlCount / settings.freeTesterEvery15mlCount)
      : 0;

  const requestedFreeTesterTotal = mergedFreeTesterInputs.reduce(
    (sum, line) => sum + line.quantity,
    0,
  );

  if (requestedFreeTesterTotal > eligibleFreeTesters) {
    throw new OrderDomainError(
      400,
      "FREE_TESTER_LIMIT_EXCEEDED",
      eligibleFreeTesters === 0
        ? "This order does not qualify for free testers."
        : `This order qualifies for at most ${eligibleFreeTesters} free 1.5 ml ${eligibleFreeTesters === 1 ? "tester" : "testers"}.`,
      { eligibleFreeTesters, requestedFreeTesterTotal },
    );
  }

  const freeTesters: ComputedFreeTesterLine[] = mergedFreeTesterInputs.map(
    (line) => {
      const variant = requireActiveVariant(line.variantId);
      if (variant.sizeType !== "TESTER_1_5ML") {
        throw new OrderDomainError(
          400,
          "INVALID_FREE_TESTER",
          "Free testers must be 1.5 ml tester variants.",
        );
      }
      return {
        variantId: variant.id,
        productNameSnapshot: variant.productName,
        sizeLabelSnapshot: variant.sizeLabel,
        quantity: line.quantity,
        unitCostBdt: variant.costBdt,
      };
    },
  );

  // 5. Subtotal, discount, delivery charge, and advance requirement
  const itemsSubtotalBdt = standardSubtotalBdt + bundleSubtotalBdt;

  let discountBdt = 0;
  if (discount && discount.value > 0) {
    if (discount.type === "PERCENT") {
      discountBdt = calculatePercentageDiscountBdt(
        itemsSubtotalBdt,
        discount.value,
      );
    } else {
      if (discount.value > itemsSubtotalBdt) {
        throw new OrderDomainError(
          400,
          "INVALID_DISCOUNT",
          `Discount cannot exceed the item subtotal (৳${itemsSubtotalBdt}).`,
        );
      }
      discountBdt = discount.value;
    }
    discountBdt = Math.min(discountBdt, itemsSubtotalBdt);
  }

  let deliveryChargeBdt = 0;
  let advanceRequiredBdt = 0;

  if (deliveryArea === "INSIDE_DHAKA") {
    deliveryChargeBdt = settings.deliveryInsideDhakaBdt;
    advanceRequiredBdt = 0;
  } else if (deliveryArea === "OUTSIDE_DHAKA") {
    deliveryChargeBdt = settings.deliveryOutsideDhakaBdt;
    advanceRequiredBdt = settings.requireAdvanceOutsideDhaka
      ? deliveryChargeBdt
      : 0;
  }

  const totalBdt = itemsSubtotalBdt - discountBdt + deliveryChargeBdt;

  const { aggregatedVariantQty, sortedVariantIds } =
    aggregateOrderVariantQuantities({
      items: mergedStandardInputs,
      bundles: params.bundles,
      freeTesters: mergedFreeTesterInputs,
    });

  return {
    standardItems,
    bundles,
    freeTesters,
    itemsSubtotalBdt,
    discountBdt,
    deliveryChargeBdt,
    totalBdt,
    advanceRequiredBdt,
    eligibleFreeTesters,
    aggregatedVariantQty,
    sortedVariantIds,
  };
}
