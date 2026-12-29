"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  clampBagQuantity,
  EMPTY_SHOP_BAG_STATE,
  MAX_BAG_BUNDLES,
  MAX_BAG_ITEM_QTY,
  MAX_FREE_TESTERS,
  parseStoredBagState,
  readStoredBagState,
  SHOP_BAG_STORAGE_KEY,
  trimFreeTestersToCap,
  writeStoredBagState,
  type BagBundleEntry,
  type BagBundleType,
  type BagEntry,
  type ShopBagState,
} from "@/lib/shop-bag";

export interface AddBagResult {
  quantity: number;
  capped: boolean;
}

interface ShopBagContextValue {
  entries: BagEntry[];
  bundles: BagBundleEntry[];
  freeTesters: BagEntry[];
  /** Total paid units: sum(items.quantity) + bundles.length * 3 (excludes free testers) */
  totalCount: number;
  hydrated: boolean;
  addItem: (variantId: string, quantity?: number) => AddBagResult;
  updateQuantity: (variantId: string, nextQuantity: number) => void;
  removeItem: (variantId: string) => void;
  addBundle: (
    bundleType: BagBundleType,
    variantIds: [string, string, string],
  ) => boolean;
  removeBundle: (bundleId: string) => void;
  addFreeTester: (variantId: string, maxAllowed: number) => void;
  decrementFreeTester: (variantId: string) => void;
  removeFreeTester: (variantId: string) => void;
  trimFreeTesters: (maxAllowed: number) => void;
  clearBag: () => void;
}

const ShopBagContext = createContext<ShopBagContextValue | null>(null);

function makeBundleId(): string {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return crypto.randomUUID();
  }
  return `b-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function ShopBagProvider({
  children,
}: Readonly<{ children: ReactNode }>) {
  const [bagState, setBagState] = useState<ShopBagState>(EMPTY_SHOP_BAG_STATE);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    const initial = readStoredBagState();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- intentional one-time hydration from localStorage
    setBagState(initial);
    setHydrated(true);

    const handleStorage = (event: StorageEvent) => {
      if (event.key !== SHOP_BAG_STORAGE_KEY) return;
      setBagState(parseStoredBagState(event.newValue));
    };

    window.addEventListener("storage", handleStorage);
    return () => {
      window.removeEventListener("storage", handleStorage);
    };
  }, []);

  const commit = useCallback(
    (updater: (prev: ShopBagState) => ShopBagState) => {
      setBagState((prev) => {
        const next = updater(prev);
        writeStoredBagState(next);
        return next;
      });
    },
    [],
  );

  const addItem = useCallback(
    (variantId: string, quantity = 1): AddBagResult => {
      const cleanId = variantId.trim();
      const delta = clampBagQuantity(quantity);
      if (!cleanId) {
        return { quantity: 0, capped: false };
      }

      let resultingQuantity = delta;
      let wasCapped = false;

      commit((prev) => {
        const index = prev.items.findIndex(
          (item) => item.variantId === cleanId,
        );
        const current = index === -1 ? undefined : prev.items[index];
        if (!current) {
          resultingQuantity = delta;
          wasCapped = quantity > MAX_BAG_ITEM_QTY;
          return {
            ...prev,
            items: [...prev.items, { variantId: cleanId, quantity: delta }],
          };
        }

        const rawNext = current.quantity + delta;
        wasCapped = rawNext > MAX_BAG_ITEM_QTY;
        resultingQuantity = clampBagQuantity(rawNext);

        const copy = [...prev.items];
        copy[index] = { variantId: cleanId, quantity: resultingQuantity };
        return { ...prev, items: copy };
      });

      return { quantity: resultingQuantity, capped: wasCapped };
    },
    [commit],
  );

  const updateQuantity = useCallback(
    (variantId: string, nextQuantity: number) => {
      const cleanId = variantId.trim();
      if (!cleanId) return;

      commit((prev) => {
        if (!Number.isFinite(nextQuantity) || Math.trunc(nextQuantity) < 1) {
          return {
            ...prev,
            items: prev.items.filter((item) => item.variantId !== cleanId),
          };
        }

        const clamped = clampBagQuantity(nextQuantity);
        return {
          ...prev,
          items: prev.items.map((item) =>
            item.variantId === cleanId ? { ...item, quantity: clamped } : item,
          ),
        };
      });
    },
    [commit],
  );

  const removeItem = useCallback(
    (variantId: string) => {
      const cleanId = variantId.trim();
      if (!cleanId) return;
      commit((prev) => ({
        ...prev,
        items: prev.items.filter((item) => item.variantId !== cleanId),
      }));
    },
    [commit],
  );

  const addBundle = useCallback(
    (
      bundleType: BagBundleType,
      variantIds: [string, string, string],
    ): boolean => {
      const cleanSlots = variantIds.map((id) => id.trim());
      if (cleanSlots.some((id) => !id)) return false;

      let added = false;
      commit((prev) => {
        if (prev.bundles.length >= MAX_BAG_BUNDLES) {
          return prev;
        }
        added = true;
        return {
          ...prev,
          bundles: [
            ...prev.bundles,
            {
              id: makeBundleId(),
              bundleType,
              variantIds: [cleanSlots[0]!, cleanSlots[1]!, cleanSlots[2]!],
            },
          ],
        };
      });
      return added;
    },
    [commit],
  );

  const removeBundle = useCallback(
    (bundleId: string) => {
      const cleanId = bundleId.trim();
      if (!cleanId) return;
      commit((prev) => ({
        ...prev,
        bundles: prev.bundles.filter((b) => b.id !== cleanId),
      }));
    },
    [commit],
  );

  const addFreeTester = useCallback(
    (variantId: string, maxAllowed: number) => {
      const cleanId = variantId.trim();
      const cap = Math.min(MAX_FREE_TESTERS, Math.max(0, Math.trunc(maxAllowed)));
      if (!cleanId || cap <= 0) return;

      commit((prev) => {
        const currentTotal = prev.freeTesters.reduce(
          (sum, item) => sum + item.quantity,
          0,
        );
        if (currentTotal >= cap) return prev;

        const index = prev.freeTesters.findIndex(
          (item) => item.variantId === cleanId,
        );
        if (index === -1) {
          return {
            ...prev,
            freeTesters: [
              ...prev.freeTesters,
              { variantId: cleanId, quantity: 1 },
            ],
          };
        }

        const copy = [...prev.freeTesters];
        const existing = copy[index]!;
        copy[index] = {
          variantId: cleanId,
          quantity: existing.quantity + 1,
        };
        return { ...prev, freeTesters: copy };
      });
    },
    [commit],
  );

  const decrementFreeTester = useCallback(
    (variantId: string) => {
      const cleanId = variantId.trim();
      if (!cleanId) return;

      commit((prev) => {
        const next: BagEntry[] = [];
        for (const item of prev.freeTesters) {
          if (item.variantId !== cleanId) {
            next.push(item);
          } else if (item.quantity > 1) {
            next.push({ variantId: cleanId, quantity: item.quantity - 1 });
          }
        }
        return { ...prev, freeTesters: next };
      });
    },
    [commit],
  );

  const removeFreeTester = useCallback(
    (variantId: string) => {
      const cleanId = variantId.trim();
      if (!cleanId) return;
      commit((prev) => ({
        ...prev,
        freeTesters: prev.freeTesters.filter(
          (item) => item.variantId !== cleanId,
        ),
      }));
    },
    [commit],
  );

  const trimFreeTesters = useCallback(
    (maxAllowed: number) => {
      commit((prev) => {
        const currentTotal = prev.freeTesters.reduce(
          (sum, item) => sum + item.quantity,
          0,
        );
        const cap = Math.max(0, Math.trunc(maxAllowed));
        if (currentTotal <= cap) return prev;
        return {
          ...prev,
          freeTesters: trimFreeTestersToCap(prev.freeTesters, cap),
        };
      });
    },
    [commit],
  );

  const clearBag = useCallback(() => {
    commit(() => ({ ...EMPTY_SHOP_BAG_STATE }));
  }, [commit]);

  const totalCount = useMemo(
    () =>
      bagState.items.reduce((sum, entry) => sum + entry.quantity, 0) +
      bagState.bundles.length * 3,
    [bagState.items, bagState.bundles.length],
  );

  const value = useMemo<ShopBagContextValue>(
    () => ({
      entries: bagState.items,
      bundles: bagState.bundles,
      freeTesters: bagState.freeTesters,
      totalCount,
      hydrated,
      addItem,
      updateQuantity,
      removeItem,
      addBundle,
      removeBundle,
      addFreeTester,
      decrementFreeTester,
      removeFreeTester,
      trimFreeTesters,
      clearBag,
    }),
    [
      bagState.items,
      bagState.bundles,
      bagState.freeTesters,
      totalCount,
      hydrated,
      addItem,
      updateQuantity,
      removeItem,
      addBundle,
      removeBundle,
      addFreeTester,
      decrementFreeTester,
      removeFreeTester,
      trimFreeTesters,
      clearBag,
    ],
  );

  return (
    <ShopBagContext.Provider value={value}>{children}</ShopBagContext.Provider>
  );
}

export function useShopBag(): ShopBagContextValue {
  const ctx = useContext(ShopBagContext);
  if (!ctx) {
    throw new Error("useShopBag must be used inside ShopBagProvider");
  }
  return ctx;
}
