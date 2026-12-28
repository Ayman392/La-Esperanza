import { cookies } from "next/headers";
import type { VariantSize } from "./admin-products-api";

export type StockMovementType =
  | "BATCH_FILL"
  | "ORDER_RESERVE"
  | "ORDER_RELEASE"
  | "ORDER_DISPATCH"
  | "QUICK_SALE"
  | "RETURN_RESTOCK"
  | "RETURN_WRITEOFF"
  | "DAMAGED_WRITEOFF"
  | "ADJUSTMENT";

export interface AdminStockSummary {
  lowStockCount: number;
  totalOnHand: number;
  totalReserved: number;
  totalAvailable: number;
  activeVariantCount: number;
}

export interface AdminStockBatch {
  id: string;
  batchNumber: string;
  variantId: string;
  initialQty: number;
  remainingQty: number;
  filledAt: string;
  filledAtDhaka: string;
  notes: string | null;
  createdAt: string;
}

export interface AdminStockVariantRow {
  variantId: string;
  productId: string;
  productName: string;
  productSlug: string;
  inspiredBy: string;
  productIsActive: boolean;
  sku: string;
  sizeType: VariantSize;
  sizeLabel: string;
  variantIsActive: boolean;
  stockOnHand: number;
  stockReserved: number;
  availableStock: number;
  lowStockThreshold: number;
  isLowStock: boolean;
  batches: AdminStockBatch[];
}

export interface AdminStockOverviewResponse {
  items: AdminStockVariantRow[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  summary: AdminStockSummary;
  todayDhaka: string;
}

export interface AdminStockMovement {
  id: string;
  variantId: string;
  productName: string;
  sizeLabel: string;
  sku: string;
  batchId: string | null;
  batchNumber: string | null;
  type: StockMovementType;
  quantityDelta: number;
  reservedDelta: number;
  reason: string | null;
  actorName: string | null;
  createdAt: string;
}

export interface AdminStockMovementsResponse {
  items: AdminStockMovement[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

const API_SERVER_URL = (
  process.env.API_SERVER_URL ?? "http://localhost:4000"
).replace(/\/$/, "");

async function getCookieHeader(): Promise<string> {
  const cookieStore = await cookies();
  return cookieStore.toString();
}

export async function fetchAdminStockSummaryServer(): Promise<
  | { status: "ok"; summary: AdminStockSummary }
  | { status: "error"; message: string }
> {
  const cookieHeader = await getCookieHeader();
  try {
    const res = await fetch(
      `${API_SERVER_URL}/api/admin/stock/summary?disableRefresh=true`,
      {
        method: "GET",
        headers: cookieHeader ? { Cookie: cookieHeader } : {},
        cache: "no-store",
      },
    );
    if (!res.ok) {
      return { status: "error", message: "Could not load stock summary." };
    }
    const payload = (await res.json()) as { summary: AdminStockSummary };
    return { status: "ok", summary: payload.summary };
  } catch {
    return { status: "error", message: "Could not reach server for stock summary." };
  }
}

export async function fetchAdminStockOverviewServer(opts?: {
  lowStockOnly?: boolean;
}): Promise<
  | { status: "ok"; data: AdminStockOverviewResponse }
  | { status: "error"; message: string }
> {
  const cookieHeader = await getCookieHeader();
  try {
    const params = new URLSearchParams({
      disableRefresh: "true",
      page: "1",
      pageSize: "20",
    });
    if (opts?.lowStockOnly) {
      params.set("lowStockOnly", "true");
    }

    const res = await fetch(
      `${API_SERVER_URL}/api/admin/stock/overview?${params.toString()}`,
      {
        method: "GET",
        headers: cookieHeader ? { Cookie: cookieHeader } : {},
        cache: "no-store",
      },
    );
    if (!res.ok) {
      return { status: "error", message: "Could not load stock levels from the server." };
    }
    const data = (await res.json()) as AdminStockOverviewResponse;
    return { status: "ok", data };
  } catch {
    return { status: "error", message: "Could not reach the server to load stock." };
  }
}

export async function fetchAdminStockMovementsServer(): Promise<
  | { status: "ok"; data: AdminStockMovementsResponse }
  | { status: "error"; message: string }
> {
  const cookieHeader = await getCookieHeader();
  try {
    const res = await fetch(
      `${API_SERVER_URL}/api/admin/stock/movements?disableRefresh=true&page=1&pageSize=20`,
      {
        method: "GET",
        headers: cookieHeader ? { Cookie: cookieHeader } : {},
        cache: "no-store",
      },
    );
    if (!res.ok) {
      return { status: "error", message: "Could not load movement history." };
    }
    const data = (await res.json()) as AdminStockMovementsResponse;
    return { status: "ok", data };
  } catch {
    return { status: "error", message: "Could not reach the server for movement history." };
  }
}
