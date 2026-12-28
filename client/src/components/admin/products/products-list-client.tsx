"use client";

import {
  Filter,
  Loader2,
  Package,
  Pencil,
  Plus,
  Power,
  Search,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import AdminPageHeader from "@/components/admin/admin-page-header";
import { formatTaka } from "@/components/admin/admin-sample-data";
import type {
  AdminProduct,
  AdminProductListResponse,
  PerfumeGender,
  VariantSize,
} from "@/lib/admin-products-api";
import { triggerPublicProductsRevalidate } from "@/lib/revalidate-public-products";

interface ProductsListClientProps {
  initialData: AdminProductListResponse;
}

const GENDER_LABEL: Record<PerfumeGender, string> = {
  MEN: "Men",
  WOMEN: "Women",
  UNISEX: "Unisex",
};

function findVariant(product: AdminProduct, size: VariantSize) {
  return product.variants.find((v) => v.sizeType === size);
}

export default function ProductsListClient({
  initialData,
}: ProductsListClientProps) {
  const [data, setData] = useState<AdminProductListResponse>(initialData);
  const [query, setQuery] = useState("");
  const [gender, setGender] = useState<"ALL" | PerfumeGender>("ALL");
  const [status, setStatus] = useState<"all" | "active" | "inactive">("all");
  const [page, setPage] = useState(initialData.page);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const didMountRef = useRef(false);

  const fetchList = useCallback(
    async (opts: {
      q: string;
      gender: "ALL" | PerfumeGender;
      status: "all" | "active" | "inactive";
      page: number;
    }) => {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams();
        if (opts.q.trim()) params.set("q", opts.q.trim());
        params.set("gender", opts.gender);
        params.set("status", opts.status);
        params.set("page", String(opts.page));
        params.set("pageSize", String(data.pageSize));

        const res = await fetch(`/api/admin/products?${params.toString()}`, {
          method: "GET",
          credentials: "same-origin",
          cache: "no-store",
        });
        if (!res.ok) {
          throw new Error("Could not load products.");
        }
        const next = (await res.json()) as AdminProductListResponse;
        setData(next);
      } catch {
        setError("Could not load products from the server. Please try again.");
      } finally {
        setLoading(false);
      }
    },
    [data.pageSize],
  );

  useEffect(() => {
    if (!didMountRef.current) {
      didMountRef.current = true;
      return;
    }
    const timer = setTimeout(() => {
      void fetchList({ q: query, gender, status, page });
    }, 220);
    return () => clearTimeout(timer);
  }, [fetchList, gender, page, query, status]);

  const handleToggleStatus = async (product: AdminProduct) => {
    if (togglingId) return;
    setTogglingId(product.id);
    setError(null);

    try {
      const res = await fetch(
        `/api/admin/products/${encodeURIComponent(product.id)}/status`,
        {
          method: "PATCH",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ isActive: !product.isActive }),
        },
      );
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as {
          error?: string;
        } | null;
        throw new Error(body?.error ?? "Could not update product status.");
      }
      await triggerPublicProductsRevalidate();
      await fetchList({ q: query, gender, status, page });
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not update product status.",
      );
    } finally {
      setTogglingId(null);
    }
  };

  const hasFilters =
    query.trim().length > 0 || gender !== "ALL" || status !== "all";

  return (
    <>
      <AdminPageHeader
        actions={
          <Link className="gd-primary" href="/admin/products/new">
            <Plus aria-hidden="true" />
            Add perfume
          </Link>
        }
        description="Add and edit perfumes, scent notes, photos, and editable ৳ prices."
        title="Products"
      />

      <section className="gd-panel" data-gd-enter>
        <header className="gd-panel-head">
          <div>
            <h2>Perfume catalog</h2>
            <p>
              {data.total} perfume{data.total === 1 ? "" : "s"} · prices in BDT
              (৳)
            </p>
          </div>

          <div className="gd-table-tools">
            <label className="gd-search">
              <Search aria-hidden="true" />
              <input
                aria-label="Search perfumes"
                onChange={(event) => {
                  setQuery(event.target.value);
                  setPage(1);
                }}
                placeholder="Search perfumes"
                type="search"
                value={query}
              />
            </label>

            <label className="gd-filter">
              <Filter aria-hidden="true" />
              <select
                aria-label="Filter by gender"
                onChange={(event) => {
                  setGender(event.target.value as "ALL" | PerfumeGender);
                  setPage(1);
                }}
                value={gender}
              >
                <option value="ALL">All genders</option>
                <option value="MEN">Men</option>
                <option value="WOMEN">Women</option>
                <option value="UNISEX">Unisex</option>
              </select>
            </label>

            <label className="gd-filter">
              <Filter aria-hidden="true" />
              <select
                aria-label="Filter by status"
                onChange={(event) => {
                  setStatus(
                    event.target.value as "all" | "active" | "inactive",
                  );
                  setPage(1);
                }}
                value={status}
              >
                <option value="all">All statuses</option>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </select>
            </label>
          </div>
        </header>

        {error ? (
          <div className="gd-alert-error mb-3 flex items-center justify-between gap-3" role="alert">
            <span>{error}</span>
            <button
              className="gd-row-btn"
              onClick={() => void fetchList({ q: query, gender, status, page })}
              type="button"
            >
              Retry
            </button>
          </div>
        ) : null}

        {loading && data.items.length === 0 ? (
          <p className="gd-empty flex items-center gap-2" role="status">
            <Loader2 aria-hidden="true" className="size-4 animate-spin" />
            Loading perfumes…
          </p>
        ) : data.items.length === 0 ? (
          <div className="gd-empty flex flex-wrap items-center justify-between gap-3" role="status">
            <span>
              {hasFilters
                ? "No perfumes match your search or filters."
                : "No perfumes added yet. Add your first perfume to begin building the catalog."}
            </span>
            {!hasFilters ? (
              <Link className="gd-primary" href="/admin/products/new">
                <Plus aria-hidden="true" />
                Add perfume
              </Link>
            ) : null}
          </div>
        ) : (
          <>
            <div className="gd-table-scroll">
              <table>
                <thead>
                  <tr>
                    <th scope="col">Perfume</th>
                    <th scope="col">Gender</th>
                    <th scope="col">15 ml</th>
                    <th scope="col">30 ml</th>
                    <th scope="col">1.5 ml Tester</th>
                    <th scope="col">Status</th>
                    <th scope="col">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((product) => {
                    const v15 = findVariant(product, "BOTTLE_15ML");
                    const v30 = findVariant(product, "BOTTLE_30ML");
                    const vTester = findVariant(product, "TESTER_1_5ML");
                    const coverUrl = product.imageUrls[0];

                    return (
                      <tr key={product.id}>
                        <td>
                          <div className="gd-product-cell">
                            <span className="gd-product-thumb">
                              {coverUrl ? (
                                <Image
                                  alt={product.name}
                                  fill
                                  sizes="40px"
                                  src={coverUrl}
                                />
                              ) : (
                                <Package aria-hidden="true" className="size-4" />
                              )}
                            </span>
                            <div>
                              <span className="gd-product-name">
                                {product.name}
                              </span>
                              <span className="gd-product-sub">
                                Inspired by {product.inspiredBy}
                              </span>
                            </div>
                          </div>
                        </td>
                        <td>
                          {GENDER_LABEL[product.gender]} · {product.concentration}
                        </td>
                        <td>
                          {v15 ? (
                            <span
                              className={v15.isActive ? "" : "gd-price-off"}
                              title={v15.isActive ? undefined : "Size disabled"}
                            >
                              {formatTaka(v15.priceBdt)}
                            </span>
                          ) : (
                            "—"
                          )}
                        </td>
                        <td>
                          {v30 ? (
                            <span
                              className={v30.isActive ? "" : "gd-price-off"}
                              title={v30.isActive ? undefined : "Size disabled"}
                            >
                              {formatTaka(v30.priceBdt)}
                            </span>
                          ) : (
                            "—"
                          )}
                        </td>
                        <td>
                          {vTester ? (
                            <span
                              className={vTester.isActive ? "" : "gd-price-off"}
                              title={
                                vTester.isActive ? undefined : "Size disabled"
                              }
                            >
                              {formatTaka(vTester.priceBdt)}
                            </span>
                          ) : (
                            "—"
                          )}
                        </td>
                        <td>
                          <span
                            className="gd-status"
                            data-state={product.isActive ? "teal" : "coral"}
                          >
                            <i aria-hidden="true" />
                            {product.isActive ? "Active" : "Inactive"}
                          </span>
                        </td>
                        <td>
                          <div className="gd-row-actions">
                            <Link
                              className="gd-row-btn"
                              href={`/admin/products/${product.id}/edit`}
                            >
                              <Pencil aria-hidden="true" className="size-3" />
                              Edit
                            </Link>
                            <button
                              className="gd-row-btn"
                              disabled={togglingId === product.id}
                              onClick={() => void handleToggleStatus(product)}
                              type="button"
                            >
                              <Power aria-hidden="true" className="size-3" />
                              {togglingId === product.id
                                ? "Updating…"
                                : product.isActive
                                  ? "Deactivate"
                                  : "Activate"}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {data.totalPages > 1 ? (
              <div className="gd-pagination">
                <span>
                  Page {data.page} of {data.totalPages} ({data.total} total)
                </span>
                <div className="gd-row-actions">
                  <button
                    className="gd-row-btn"
                    disabled={loading || data.page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    type="button"
                  >
                    Previous
                  </button>
                  <button
                    className="gd-row-btn"
                    disabled={loading || data.page >= data.totalPages}
                    onClick={() =>
                      setPage((p) => Math.min(data.totalPages, p + 1))
                    }
                    type="button"
                  >
                    Next
                  </button>
                </div>
              </div>
            ) : null}
          </>
        )}
      </section>
    </>
  );
}
