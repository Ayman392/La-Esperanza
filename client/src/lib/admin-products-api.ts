import { cookies } from "next/headers";

export type PerfumeGender = "MEN" | "WOMEN" | "UNISEX";
export type VariantSize = "BOTTLE_15ML" | "BOTTLE_30ML" | "TESTER_1_5ML";

export interface AdminVariant {
  id: string;
  sku: string;
  sizeType: VariantSize;
  sizeLabel: string;
  priceBdt: number;
  costBdt: number | null;
  stockOnHand: number;
  stockReserved: number;
  isActive: boolean;
}

export interface AdminProduct {
  id: string;
  slug: string;
  name: string;
  inspiredBy: string;
  gender: PerfumeGender;
  concentration: string;
  description: string | null;
  topNotes: string[];
  heartNotes: string[];
  baseNotes: string[];
  longevity: string | null;
  projection: string | null;
  seasons: string[];
  occasions: string[];
  imageUrls: string[];
  isActive: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
  variants: AdminVariant[];
}

export interface AdminProductDefaults {
  pricesBdt: Record<VariantSize, number>;
  sizeLabels: Record<VariantSize, string>;
  seasons: readonly string[];
  occasions: readonly string[];
  maxPhotos: number;
}

export interface AdminProductListResponse {
  items: AdminProduct[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  defaults: AdminProductDefaults;
}

export interface ProductVariantPayload {
  sizeType: VariantSize;
  priceBdt: number;
  costBdt: number | null;
  isActive: boolean;
}

export interface ProductFormPayload {
  name: string;
  inspiredBy: string;
  gender: PerfumeGender;
  concentration: string;
  description: string | null;
  topNotes: string[];
  heartNotes: string[];
  baseNotes: string[];
  longevity: string | null;
  projection: string | null;
  seasons: string[];
  occasions: string[];
  imageUrls: string[];
  isActive: boolean;
  variants: ProductVariantPayload[];
}

const API_SERVER_URL = (
  process.env.API_SERVER_URL ?? "http://localhost:4000"
).replace(/\/$/, "");

async function getCookieHeader(): Promise<string> {
  const cookieStore = await cookies();
  return cookieStore.toString();
}

export async function fetchAdminProductsServer(): Promise<
  | { status: "ok"; data: AdminProductListResponse }
  | { status: "error"; message: string }
> {
  const cookieHeader = await getCookieHeader();
  try {
    const res = await fetch(
      `${API_SERVER_URL}/api/admin/products?disableRefresh=true&page=1&pageSize=20`,
      {
        method: "GET",
        headers: cookieHeader ? { Cookie: cookieHeader } : {},
        cache: "no-store",
      },
    );
    if (!res.ok) {
      return {
        status: "error",
        message: "Could not load products from the server. Please try again.",
      };
    }
    const data = (await res.json()) as AdminProductListResponse;
    return { status: "ok", data };
  } catch {
    return {
      status: "error",
      message: "Could not reach the server to load products.",
    };
  }
}

export async function fetchAdminProductDefaultsServer(): Promise<
  | { status: "ok"; defaults: AdminProductDefaults }
  | { status: "error"; message: string }
> {
  const cookieHeader = await getCookieHeader();
  try {
    const res = await fetch(
      `${API_SERVER_URL}/api/admin/products/defaults?disableRefresh=true`,
      {
        method: "GET",
        headers: cookieHeader ? { Cookie: cookieHeader } : {},
        cache: "no-store",
      },
    );
    if (!res.ok) {
      return {
        status: "error",
        message: "Could not load default product settings from the server.",
      };
    }
    const payload = (await res.json()) as { defaults: AdminProductDefaults };
    return { status: "ok", defaults: payload.defaults };
  } catch {
    return {
      status: "error",
      message: "Could not reach the server to load product defaults.",
    };
  }
}

export async function fetchAdminProductByIdServer(id: string): Promise<
  | { status: "ok"; product: AdminProduct; defaults: AdminProductDefaults }
  | { status: "not-found" }
  | { status: "error"; message: string }
> {
  const cookieHeader = await getCookieHeader();
  try {
    const res = await fetch(
      `${API_SERVER_URL}/api/admin/products/${encodeURIComponent(id)}?disableRefresh=true`,
      {
        method: "GET",
        headers: cookieHeader ? { Cookie: cookieHeader } : {},
        cache: "no-store",
      },
    );
    if (res.status === 404) {
      return { status: "not-found" };
    }
    if (!res.ok) {
      return {
        status: "error",
        message: "Could not load this perfume from the server.",
      };
    }
    const payload = (await res.json()) as {
      product: AdminProduct;
      defaults: AdminProductDefaults;
    };
    return {
      status: "ok",
      product: payload.product,
      defaults: payload.defaults,
    };
  } catch {
    return {
      status: "error",
      message: "Could not reach the server to load this perfume.",
    };
  }
}
