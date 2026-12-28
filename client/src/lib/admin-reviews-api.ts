import { cookies } from "next/headers";

export interface AdminReview {
  id: string;
  quote: string;
  authorName: string;
  authorMeta: string | null;
  rating: number | null;
  productId: string | null;
  productName: string | null;
  imageUrl: string | null;
  isPublished: boolean;
  isDemo: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export interface AdminReviewProductOption {
  id: string;
  name: string;
}

export interface AdminReviewListResponse {
  items: AdminReview[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  summary: {
    totalCount: number;
    publishedCount: number;
    demoCount: number;
  };
  products: AdminReviewProductOption[];
}

const API_SERVER_URL = (
  process.env.API_SERVER_URL ?? "http://localhost:4000"
).replace(/\/$/, "");

async function getCookieHeader(): Promise<string> {
  const store = await cookies();
  return store
    .getAll()
    .map((c) => `${c.name}=${c.value}`)
    .join("; ");
}

export async function fetchAdminReviewsServer(): Promise<
  | { status: "ok"; data: AdminReviewListResponse }
  | { status: "error"; message: string }
> {
  const cookieHeader = await getCookieHeader();
  try {
    const res = await fetch(
      `${API_SERVER_URL}/api/admin/reviews?page=1&pageSize=20&disableRefresh=true`,
      {
        method: "GET",
        headers: cookieHeader ? { Cookie: cookieHeader } : {},
        cache: "no-store",
      },
    );
    if (!res.ok) {
      return {
        status: "error",
        message: "Could not load reviews from the server.",
      };
    }
    const data = (await res.json()) as AdminReviewListResponse;
    return { status: "ok", data };
  } catch {
    return {
      status: "error",
      message: "Could not reach the server to load reviews.",
    };
  }
}
