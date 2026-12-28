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
  MAX_BAG_ITEM_QTY,
  parseStoredBag,
  readStoredBag,
  SHOP_BAG_STORAGE_KEY,
  writeStoredBag,
  type BagEntry,
} from "@/lib/shop-bag";

export interface AddBagResult {
  quantity: number;
  capped: boolean;
}

interface ShopBagContextValue {
  entries: BagEntry[];
  totalCount: number;
  hydrated: boolean;
  addItem: (variantId: string, quantity?: number) => AddBagResult;
  updateQuantity: (variantId: string, nextQuantity: number) => void;
  removeItem: (variantId: string) => void;
  clearBag: () => void;
}

const ShopBagContext = createContext<ShopBagContextValue | null>(null);

export function ShopBagProvider({
  children,
}: Readonly<{ children: ReactNode }>) {
  const [entries, setEntries] = useState<BagEntry[]>([]);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    const initial = readStoredBag();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- intentional one-time hydration from localStorage
    setEntries(initial);
    setHydrated(true);

    const handleStorage = (event: StorageEvent) => {
      if (event.key !== SHOP_BAG_STORAGE_KEY) return;
      setEntries(parseStoredBag(event.newValue));
    };

    window.addEventListener("storage", handleStorage);
    return () => {
      window.removeEventListener("storage", handleStorage);
    };
  }, []);

  const commit = useCallback((updater: (prev: BagEntry[]) => BagEntry[]) => {
    setEntries((prev) => {
      const next = updater(prev);
      writeStoredBag(next);
      return next;
    });
  }, []);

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
        const index = prev.findIndex((item) => item.variantId === cleanId);
        const current = index === -1 ? undefined : prev[index];
        if (!current) {
          resultingQuantity = delta;
          wasCapped = quantity > MAX_BAG_ITEM_QTY;
          return [...prev, { variantId: cleanId, quantity: delta }];
        }

        const rawNext = current.quantity + delta;
        wasCapped = rawNext > MAX_BAG_ITEM_QTY;
        resultingQuantity = clampBagQuantity(rawNext);

        const copy = [...prev];
        copy[index] = { variantId: cleanId, quantity: resultingQuantity };
        return copy;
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
          return prev.filter((item) => item.variantId !== cleanId);
        }

        const clamped = clampBagQuantity(nextQuantity);
        return prev.map((item) =>
          item.variantId === cleanId ? { ...item, quantity: clamped } : item,
        );
      });
    },
    [commit],
  );

  const removeItem = useCallback(
    (variantId: string) => {
      const cleanId = variantId.trim();
      if (!cleanId) return;
      commit((prev) => prev.filter((item) => item.variantId !== cleanId));
    },
    [commit],
  );

  const clearBag = useCallback(() => {
    commit(() => []);
  }, [commit]);

  const totalCount = useMemo(
    () => entries.reduce((sum, entry) => sum + entry.quantity, 0),
    [entries],
  );

  const value = useMemo<ShopBagContextValue>(
    () => ({
      entries,
      totalCount,
      hydrated,
      addItem,
      updateQuantity,
      removeItem,
      clearBag,
    }),
    [entries, totalCount, hydrated, addItem, updateQuantity, removeItem, clearBag],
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
