"use client";

import {
  AlertTriangle,
  Boxes,
  Filter,
  Loader2,
  Pencil,
  Plus,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";
import Link from "next/link";
import {
  type FormEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import AdminPageHeader from "@/components/admin/admin-page-header";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import type { VariantSize } from "@/lib/admin-products-api";
import type {
  AdminStockMovementsResponse,
  AdminStockOverviewResponse,
  AdminStockVariantRow,
  StockMovementType,
} from "@/lib/admin-stock-api";
import { triggerPublicProductsRevalidate } from "@/lib/revalidate-public-products";

interface StockClientProps {
  initialOverview: AdminStockOverviewResponse;
  initialMovements: AdminStockMovementsResponse;
  initialLowStockOnly: boolean;
}

const MOVEMENT_LABELS: Record<StockMovementType, string> = {
  BATCH_FILL: "Batch fill",
  ADJUSTMENT: "Adjustment",
  DAMAGED_WRITEOFF: "Damaged write-off",
  ORDER_RESERVE: "Order reserve",
  ORDER_RELEASE: "Order release",
  ORDER_DISPATCH: "Order dispatch",
  QUICK_SALE: "Quick sale",
  RETURN_RESTOCK: "Return restock",
  RETURN_WRITEOFF: "Return write-off",
};

function generateClientIdempotencyKey(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `idemp-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function formatDhakaTimestamp(iso: string): string {
  try {
    return new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Dhaka",
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function StockDialog({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const labelId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (!dialog.open) {
      dialog.showModal();
    }
  }, []);

  return (
    <dialog
      aria-labelledby={labelId}
      className="gd-dialog"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          event.currentTarget.close();
        }
      }}
      onClose={onClose}
      ref={ref}
    >
      <section className="gd-dialog-inner">
        <header>
          <h2 id={labelId}>{title}</h2>
          <button
            aria-label="Close dialog"
            className="gd-icon-button"
            onClick={() => ref.current?.close()}
            type="button"
          >
            <X aria-hidden="true" />
          </button>
        </header>
        {children}
      </section>
    </dialog>
  );
}

export default function StockClient({
  initialOverview,
  initialMovements,
  initialLowStockOnly,
}: StockClientProps) {
  const [overview, setOverview] =
    useState<AdminStockOverviewResponse>(initialOverview);
  const [movements, setMovements] =
    useState<AdminStockMovementsResponse>(initialMovements);

  // Stock table filters
  const [query, setQuery] = useState("");
  const [sizeType, setSizeType] = useState<"ALL" | VariantSize>("ALL");
  const [lowStockOnly, setLowStockOnly] = useState(initialLowStockOnly);
  const [includeInactive, setIncludeInactive] = useState(false);
  const [stockPage, setStockPage] = useState(initialOverview.page);
  const [stockLoading, setStockLoading] = useState(false);
  const [stockError, setStockError] = useState<string | null>(null);

  // Movements filters
  const [movQuery, setMovQuery] = useState("");
  const [movType, setMovType] = useState<"ALL" | StockMovementType>("ALL");
  const [movPage, setMovPage] = useState(initialMovements.page);
  const [movLoading, setMovLoading] = useState(false);
  const [movError, setMovError] = useState<string | null>(null);

  // Active modals
  const [fillModalVariantId, setFillModalVariantId] = useState<string | null>(
    null,
  );
  const [adjustModalRow, setAdjustModalRow] =
    useState<AdminStockVariantRow | null>(null);
  const [thresholdModalRow, setThresholdModalRow] =
    useState<AdminStockVariantRow | null>(null);

  const stockMountedRef = useRef(false);
  const movMountedRef = useRef(false);

  const loadOverview = useCallback(
    async (opts: {
      q: string;
      sizeType: "ALL" | VariantSize;
      lowStockOnly: boolean;
      includeInactive: boolean;
      page: number;
    }) => {
      setStockLoading(true);
      setStockError(null);
      try {
        const params = new URLSearchParams({
          page: String(opts.page),
          pageSize: String(overview.pageSize),
          sizeType: opts.sizeType,
          lowStockOnly: String(opts.lowStockOnly),
          includeInactive: String(opts.includeInactive),
        });
        if (opts.q.trim()) params.set("q", opts.q.trim());

        const res = await fetch(
          `/api/admin/stock/overview?${params.toString()}`,
          { method: "GET", credentials: "same-origin", cache: "no-store" },
        );
        if (!res.ok) throw new Error("Failed to load stock levels.");
        const next = (await res.json()) as AdminStockOverviewResponse;
        setOverview(next);
      } catch {
        setStockError("Could not load stock levels. Please try again.");
      } finally {
        setStockLoading(false);
      }
    },
    [overview.pageSize],
  );

  const loadMovements = useCallback(
    async (opts: {
      q: string;
      type: "ALL" | StockMovementType;
      page: number;
    }) => {
      setMovLoading(true);
      setMovError(null);
      try {
        const params = new URLSearchParams({
          page: String(opts.page),
          pageSize: String(movements.pageSize),
          type: opts.type,
        });
        if (opts.q.trim()) params.set("q", opts.q.trim());

        const res = await fetch(
          `/api/admin/stock/movements?${params.toString()}`,
          { method: "GET", credentials: "same-origin", cache: "no-store" },
        );
        if (!res.ok) throw new Error("Failed to load movement history.");
        const next = (await res.json()) as AdminStockMovementsResponse;
        setMovements(next);
      } catch {
        setMovError("Could not load movement history. Please try again.");
      } finally {
        setMovLoading(false);
      }
    },
    [movements.pageSize],
  );

  useEffect(() => {
    if (!stockMountedRef.current) {
      stockMountedRef.current = true;
      return;
    }
    const timer = setTimeout(() => {
      void loadOverview({
        q: query,
        sizeType,
        lowStockOnly,
        includeInactive,
        page: stockPage,
      });
    }, 200);
    return () => clearTimeout(timer);
  }, [includeInactive, loadOverview, lowStockOnly, query, sizeType, stockPage]);

  useEffect(() => {
    if (!movMountedRef.current) {
      movMountedRef.current = true;
      return;
    }
    const timer = setTimeout(() => {
      void loadMovements({ q: movQuery, type: movType, page: movPage });
    }, 200);
    return () => clearTimeout(timer);
  }, [loadMovements, movPage, movQuery, movType]);

  const refreshAll = useCallback(async () => {
    await Promise.all([
      loadOverview({
        q: query,
        sizeType,
        lowStockOnly,
        includeInactive,
        page: stockPage,
      }),
      loadMovements({ q: movQuery, type: movType, page: 1 }),
    ]);
    setMovPage(1);
  }, [
    includeInactive,
    loadMovements,
    loadOverview,
    lowStockOnly,
    movQuery,
    movType,
    query,
    sizeType,
    stockPage,
  ]);

  const openRecordBatch = (variantId?: string) => {
    const defaultId = variantId ?? overview.items[0]?.variantId ?? "";
    setFillModalVariantId(defaultId);
  };

  return (
    <>
      <AdminPageHeader
        actions={
          <Button
            className="gd-primary"
            disabled={overview.items.length === 0}
            onClick={() => openRecordBatch()}
            type="button"
          >
            <Plus aria-hidden="true" />
            Record filled batch
          </Button>
        }
        description="Track on-hand, reserved, and available bottles per size, record filled batches, and audit every adjustment."
        title="Stock"
      />

      <div className="gd-form-stack">
        {/* Live stock summary strip */}
        <section
          aria-label="Stock summary"
          className="gd-metric-grid"
        >
          <article className="gd-metric">
            <div className="gd-metric-head">
              <span>On hand</span>
              <span aria-hidden="true" className="gd-metric-icon">
                <Boxes />
              </span>
            </div>
            <strong className="gd-metric-value">
              {overview.summary.totalOnHand}
            </strong>
            <div className="gd-metric-caption">
              <span>across {overview.summary.activeVariantCount} active sizes</span>
            </div>
          </article>

          <article className="gd-metric">
            <div className="gd-metric-head">
              <span>Reserved</span>
              <span aria-hidden="true" className="gd-metric-icon">
                <SlidersHorizontal />
              </span>
            </div>
            <strong className="gd-metric-value">
              {overview.summary.totalReserved}
            </strong>
            <div className="gd-metric-caption">
              <span>held for confirmed orders</span>
            </div>
          </article>

          <article className="gd-metric" data-tone="teal">
            <div className="gd-metric-head">
              <span>Available</span>
              <span aria-hidden="true" className="gd-metric-icon">
                <Boxes />
              </span>
            </div>
            <strong className="gd-metric-value">
              {overview.summary.totalAvailable}
            </strong>
            <div className="gd-metric-caption">
              <span>on hand minus reserved</span>
            </div>
          </article>

          <article
            className="gd-metric"
            data-tone={overview.summary.lowStockCount > 0 ? "coral" : undefined}
          >
            <div className="gd-metric-head">
              <span>Low stock</span>
              <span aria-hidden="true" className="gd-metric-icon">
                <AlertTriangle />
              </span>
            </div>
            <strong className="gd-metric-value">
              {overview.summary.lowStockCount}
            </strong>
            <div className="gd-metric-caption">
              <span>available at or below limit</span>
            </div>
          </article>
        </section>

        {/* Stock levels per perfume & size */}
        <section className="gd-panel">
          <header className="gd-panel-head">
            <div>
              <h2>Stock by perfume & size</h2>
              <p>
                {overview.total} size{overview.total === 1 ? "" : "s"} · batch
                totals and variant counts stay locked in sync
              </p>
            </div>

            <div className="gd-table-tools">
              <label className="gd-search">
                <Search aria-hidden="true" />
                <input
                  aria-label="Search stock by perfume or SKU"
                  onChange={(event) => {
                    setQuery(event.target.value);
                    setStockPage(1);
                  }}
                  placeholder="Search perfume or SKU"
                  type="search"
                  value={query}
                />
              </label>

              <label className="gd-filter">
                <Filter aria-hidden="true" />
                <select
                  aria-label="Filter by size"
                  onChange={(event) => {
                    setSizeType(event.target.value as "ALL" | VariantSize);
                    setStockPage(1);
                  }}
                  value={sizeType}
                >
                  <option value="ALL">All sizes</option>
                  <option value="BOTTLE_15ML">15 ml</option>
                  <option value="BOTTLE_30ML">30 ml</option>
                  <option value="TESTER_1_5ML">1.5 ml Tester</option>
                </select>
              </label>

              <label className="gd-check-pill" data-checked={lowStockOnly}>
                <Checkbox
                  checked={lowStockOnly}
                  onCheckedChange={(checked) => {
                    setLowStockOnly(checked === true);
                    setStockPage(1);
                  }}
                />
                <span>Low stock only</span>
              </label>

              <label className="gd-check-pill" data-checked={includeInactive}>
                <Checkbox
                  checked={includeInactive}
                  onCheckedChange={(checked) => {
                    setIncludeInactive(checked === true);
                    setStockPage(1);
                  }}
                />
                <span>Show inactive</span>
              </label>
            </div>
          </header>

          {stockError ? (
            <div
              className="gd-alert-error mb-3 flex items-center justify-between gap-3"
              role="alert"
            >
              <span>{stockError}</span>
              <button
                className="gd-row-btn"
                onClick={() =>
                  void loadOverview({
                    q: query,
                    sizeType,
                    lowStockOnly,
                    includeInactive,
                    page: stockPage,
                  })
                }
                type="button"
              >
                Retry
              </button>
            </div>
          ) : null}

          {stockLoading && overview.items.length === 0 ? (
            <p className="gd-empty flex items-center gap-2" role="status">
              <Loader2 aria-hidden="true" className="size-4 animate-spin" />
              Loading stock…
            </p>
          ) : overview.items.length === 0 ? (
            <div
              className="gd-empty flex flex-wrap items-center justify-between gap-3"
              role="status"
            >
              <span>
                {query || sizeType !== "ALL" || lowStockOnly
                  ? "No perfume sizes match your filters."
                  : "No active perfume sizes yet. Add a perfume in Products first."}
              </span>
              {!query && sizeType === "ALL" && !lowStockOnly ? (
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
                      <th scope="col">Perfume & size</th>
                      <th scope="col">On hand</th>
                      <th scope="col">Reserved</th>
                      <th scope="col">Available</th>
                      <th scope="col">Low-stock limit</th>
                      <th scope="col">Status</th>
                      <th scope="col">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {overview.items.map((row) => {
                      const activeBatchesCount = row.batches.filter(
                        (b) => b.remainingQty > 0,
                      ).length;
                      const isDisabledItem =
                        !row.productIsActive || !row.variantIsActive;

                      return (
                        <tr key={row.variantId}>
                          <td>
                            <span className="gd-product-name">
                              {row.productName} · {row.sizeLabel}
                            </span>
                            <span className="gd-product-sub">
                              {row.sku} · {activeBatchesCount} batch
                              {activeBatchesCount === 1 ? "" : "es"} with stock
                            </span>
                          </td>
                          <td>{row.stockOnHand}</td>
                          <td>{row.stockReserved}</td>
                          <td>
                            <strong>{row.availableStock}</strong>
                          </td>
                          <td>
                            <button
                              aria-label={`Edit low-stock limit for ${row.productName} ${row.sizeLabel}`}
                              className="gd-row-btn"
                              onClick={() => setThresholdModalRow(row)}
                              type="button"
                            >
                              {row.lowStockThreshold}
                              <Pencil aria-hidden="true" className="size-3" />
                            </button>
                          </td>
                          <td>
                            {isDisabledItem ? (
                              <span className="gd-status" data-state="ink">
                                <i aria-hidden="true" />
                                Inactive
                              </span>
                            ) : row.isLowStock ? (
                              <span className="gd-status" data-state="coral">
                                <i aria-hidden="true" />
                                Low stock
                              </span>
                            ) : (
                              <span className="gd-status" data-state="teal">
                                <i aria-hidden="true" />
                                Healthy
                              </span>
                            )}
                          </td>
                          <td>
                            <div className="gd-row-actions">
                              <button
                                className="gd-row-btn"
                                onClick={() => openRecordBatch(row.variantId)}
                                type="button"
                              >
                                <Plus aria-hidden="true" className="size-3" />
                                Fill batch
                              </button>
                              <button
                                className="gd-row-btn"
                                disabled={row.batches.length === 0}
                                onClick={() => setAdjustModalRow(row)}
                                title={
                                  row.batches.length === 0
                                    ? "Record a batch first before adjusting stock"
                                    : undefined
                                }
                                type="button"
                              >
                                <SlidersHorizontal
                                  aria-hidden="true"
                                  className="size-3"
                                />
                                Adjust / Write off
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {overview.totalPages > 1 ? (
                <div className="gd-pagination">
                  <span>
                    Page {overview.page} of {overview.totalPages} (
                    {overview.total} total)
                  </span>
                  <div className="gd-row-actions">
                    <button
                      className="gd-row-btn"
                      disabled={stockLoading || overview.page <= 1}
                      onClick={() => setStockPage((p) => Math.max(1, p - 1))}
                      type="button"
                    >
                      Previous
                    </button>
                    <button
                      className="gd-row-btn"
                      disabled={
                        stockLoading || overview.page >= overview.totalPages
                      }
                      onClick={() =>
                        setStockPage((p) => Math.min(overview.totalPages, p + 1))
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

        {/* Paginated stock movement history */}
        <section className="gd-panel">
          <header className="gd-panel-head">
            <div>
              <h2>Movement history</h2>
              <p>
                {movements.total} recorded movement
                {movements.total === 1 ? "" : "s"} · newest first
              </p>
            </div>

            <div className="gd-table-tools">
              <label className="gd-search">
                <Search aria-hidden="true" />
                <input
                  aria-label="Search movements"
                  onChange={(event) => {
                    setMovQuery(event.target.value);
                    setMovPage(1);
                  }}
                  placeholder="Search batch or reason"
                  type="search"
                  value={movQuery}
                />
              </label>

              <label className="gd-filter">
                <Filter aria-hidden="true" />
                <select
                  aria-label="Filter movement type"
                  onChange={(event) => {
                    setMovType(event.target.value as "ALL" | StockMovementType);
                    setMovPage(1);
                  }}
                  value={movType}
                >
                  <option value="ALL">All types</option>
                  <option value="BATCH_FILL">Batch fill</option>
                  <option value="ADJUSTMENT">Adjustment</option>
                  <option value="DAMAGED_WRITEOFF">Damaged write-off</option>
                  <option value="ORDER_RESERVE">Order reserve</option>
                  <option value="ORDER_RELEASE">Order release</option>
                  <option value="ORDER_DISPATCH">Order dispatch</option>
                  <option value="QUICK_SALE">Quick sale</option>
                  <option value="RETURN_RESTOCK">Return restock</option>
                  <option value="RETURN_WRITEOFF">Return write-off</option>
                </select>
              </label>
            </div>
          </header>

          {movError ? (
            <div className="gd-alert-error mb-3" role="alert">
              {movError}
            </div>
          ) : null}

          {movLoading && movements.items.length === 0 ? (
            <p className="gd-empty flex items-center gap-2" role="status">
              <Loader2 aria-hidden="true" className="size-4 animate-spin" />
              Loading history…
            </p>
          ) : movements.items.length === 0 ? (
            <p className="gd-empty" role="status">
              No stock movements recorded yet.
            </p>
          ) : (
            <>
              <div className="gd-table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th scope="col">Date (Dhaka)</th>
                      <th scope="col">Perfume & size</th>
                      <th scope="col">Batch</th>
                      <th scope="col">Type</th>
                      <th scope="col">Change</th>
                      <th scope="col">Reason</th>
                      <th scope="col">By</th>
                    </tr>
                  </thead>
                  <tbody>
                    {movements.items.map((mov) => {
                      const isPositive = mov.quantityDelta > 0;
                      const deltaText =
                        mov.quantityDelta > 0
                          ? `+${mov.quantityDelta}`
                          : String(mov.quantityDelta);
                      return (
                        <tr key={mov.id}>
                          <td>{formatDhakaTimestamp(mov.createdAt)}</td>
                          <td>
                            {mov.productName} · {mov.sizeLabel}
                          </td>
                          <td>{mov.batchNumber ?? "—"}</td>
                          <td>
                            <span
                              className="gd-status"
                              data-state={
                                mov.type === "BATCH_FILL" || isPositive
                                  ? "teal"
                                  : mov.type === "DAMAGED_WRITEOFF" ||
                                      mov.quantityDelta < 0
                                    ? "coral"
                                    : "ink"
                              }
                            >
                              <i aria-hidden="true" />
                              {MOVEMENT_LABELS[mov.type]}
                            </span>
                          </td>
                          <td>
                            <strong>{deltaText}</strong>
                          </td>
                          <td>{mov.reason ?? "—"}</td>
                          <td>{mov.actorName ?? "System"}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {movements.totalPages > 1 ? (
                <div className="gd-pagination">
                  <span>
                    Page {movements.page} of {movements.totalPages} (
                    {movements.total} total)
                  </span>
                  <div className="gd-row-actions">
                    <button
                      className="gd-row-btn"
                      disabled={movLoading || movements.page <= 1}
                      onClick={() => setMovPage((p) => Math.max(1, p - 1))}
                      type="button"
                    >
                      Previous
                    </button>
                    <button
                      className="gd-row-btn"
                      disabled={
                        movLoading || movements.page >= movements.totalPages
                      }
                      onClick={() =>
                        setMovPage((p) => Math.min(movements.totalPages, p + 1))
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
      </div>

      {fillModalVariantId !== null ? (
        <FillBatchDialog
          defaultDate={overview.todayDhaka}
          initialVariantId={fillModalVariantId}
          onClose={() => setFillModalVariantId(null)}
          onSaved={async () => {
            setFillModalVariantId(null);
            await Promise.all([
              refreshAll(),
              triggerPublicProductsRevalidate(),
            ]);
          }}
          variants={overview.items}
        />
      ) : null}

      {adjustModalRow ? (
        <AdjustStockDialog
          onClose={() => setAdjustModalRow(null)}
          onSaved={async () => {
            setAdjustModalRow(null);
            await Promise.all([
              refreshAll(),
              triggerPublicProductsRevalidate(),
            ]);
          }}
          row={adjustModalRow}
        />
      ) : null}

      {thresholdModalRow ? (
        <ThresholdDialog
          onClose={() => setThresholdModalRow(null)}
          onSaved={async () => {
            setThresholdModalRow(null);
            await refreshAll();
          }}
          row={thresholdModalRow}
        />
      ) : null}
    </>
  );
}

function FillBatchDialog({
  variants,
  initialVariantId,
  defaultDate,
  onClose,
  onSaved,
}: {
  variants: AdminStockVariantRow[];
  initialVariantId: string;
  defaultDate: string;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [variantId, setVariantId] = useState(
    initialVariantId || variants[0]?.variantId || "",
  );
  const [filledAt, setFilledAt] = useState(defaultDate);
  const [batchNumber, setBatchNumber] = useState("");
  const [quantityText, setQuantityText] = useState("");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submitLockRef = useRef(false);
  const idempotencyKeyRef = useRef(generateClientIdempotencyKey());
  const userEditedBatchRef = useRef(false);

  const resetIdempotencyKey = () => {
    idempotencyKeyRef.current = generateClientIdempotencyKey();
  };

  useEffect(() => {
    if (!variantId || !filledAt) return;
    let cancelled = false;

    const params = new URLSearchParams({ variantId, date: filledAt });
    void fetch(`/api/admin/stock/batches/suggest?${params.toString()}`, {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
    })
      .then(async (res) => {
        if (!res.ok) return null;
        return (await res.json()) as { batchNumber: string };
      })
      .then((data) => {
        if (cancelled || !data?.batchNumber) return;
        if (!userEditedBatchRef.current) {
          setBatchNumber(data.batchNumber);
          resetIdempotencyKey();
        }
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
    };
  }, [filledAt, variantId]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitLockRef.current || submitting) return;

    const quantity = Number.parseInt(quantityText.trim(), 10);
    if (!variantId) {
      setError("Select a perfume and size.");
      return;
    }
    if (!batchNumber.trim()) {
      setError("Batch number is required.");
      return;
    }
    if (!/^\d+$/.test(quantityText.trim()) || quantity < 1) {
      setError("Enter a whole quantity of at least 1.");
      return;
    }

    submitLockRef.current = true;
    setSubmitting(true);
    setError(null);

    try {
      const res = await fetch("/api/admin/stock/batches", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          variantId,
          batchNumber: batchNumber.trim().toUpperCase(),
          quantity,
          filledAt,
          notes: notes.trim() || null,
          idempotencyKey: idempotencyKeyRef.current,
        }),
      });
      const body = (await res.json().catch(() => null)) as {
        error?: string;
      } | null;

      if (!res.ok) {
        setError(body?.error ?? "Could not record batch.");
        return;
      }

      await onSaved();
    } catch {
      setError("Network error while recording batch. Please retry.");
    } finally {
      submitLockRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <StockDialog onClose={onClose} title="Record filled batch">
      <form className="gd-form-stack" method="post" onSubmit={handleSubmit}>
        {error ? (
          <div className="gd-alert-error" role="alert">
            {error}
          </div>
        ) : null}

        <div className="gd-field">
          <Label htmlFor="batch-variant">Perfume & size</Label>
          <Select
            disabled={submitting}
            onValueChange={(value) => {
              userEditedBatchRef.current = false;
              setVariantId(value);
              resetIdempotencyKey();
            }}
            value={variantId}
          >
            <SelectTrigger
              className="gd-select-trigger w-full"
              id="batch-variant"
            >
              <SelectValue placeholder="Choose perfume & size" />
            </SelectTrigger>
            <SelectContent>
              {variants.map((v) => (
                <SelectItem key={v.variantId} value={v.variantId}>
                  {v.productName} · {v.sizeLabel} ({v.availableStock} avail)
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="gd-form-grid">
          <div className="gd-field">
            <Label htmlFor="batch-qty">Filled quantity</Label>
            <Input
              className="gd-input"
              disabled={submitting}
              id="batch-qty"
              inputMode="numeric"
              onChange={(event) => {
                setQuantityText(event.target.value);
                resetIdempotencyKey();
              }}
              pattern="[0-9]*"
              placeholder="e.g. 25"
              required
              type="text"
              value={quantityText}
            />
          </div>

          <div className="gd-field">
            <Label htmlFor="batch-date">Fill date (Dhaka)</Label>
            <Input
              className="gd-input"
              disabled={submitting}
              id="batch-date"
              onChange={(event) => {
                userEditedBatchRef.current = false;
                setFilledAt(event.target.value);
                resetIdempotencyKey();
              }}
              required
              type="date"
              value={filledAt}
            />
          </div>
        </div>

        <div className="gd-field">
          <Label htmlFor="batch-number">Unique batch number</Label>
          <Input
            className="gd-input"
            disabled={submitting}
            id="batch-number"
            maxLength={60}
            onChange={(event) => {
              userEditedBatchRef.current = true;
              setBatchNumber(event.target.value.toUpperCase());
              resetIdempotencyKey();
            }}
            placeholder="e.g. ZEUS-15-20261228-01"
            required
            type="text"
            value={batchNumber}
          />
          <span className="gd-field-hint">
            Auto-suggested using Dhaka date; editable if needed.
          </span>
        </div>

        <div className="gd-field">
          <Label htmlFor="batch-notes">Notes (optional)</Label>
          <Textarea
            className="gd-textarea"
            disabled={submitting}
            id="batch-notes"
            maxLength={300}
            onChange={(event) => {
              setNotes(event.target.value);
              resetIdempotencyKey();
            }}
            placeholder="Maceration date, oil lot, or bottle notes"
            rows={2}
            value={notes}
          />
        </div>

        <div className="gd-form-footer">
          <button className="gd-secondary" onClick={onClose} type="button">
            Cancel
          </button>
          <Button className="gd-primary" disabled={submitting} type="submit">
            {submitting ? (
              <>
                <Loader2 aria-hidden="true" className="size-4 animate-spin" />
                Saving…
              </>
            ) : (
              "Save batch"
            )}
          </Button>
        </div>
      </form>
    </StockDialog>
  );
}

function AdjustStockDialog({
  row,
  onClose,
  onSaved,
}: {
  row: AdminStockVariantRow;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const defaultBatch =
    row.batches.find((b) => b.remainingQty > 0) ?? row.batches[0];
  const [batchId, setBatchId] = useState(defaultBatch?.id ?? "");
  const [actionMode, setActionMode] = useState<
    "ADJUST_ADD" | "ADJUST_SUB" | "DAMAGED_WRITEOFF"
  >("ADJUST_SUB");
  const [qtyText, setQtyText] = useState("");
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submitLockRef = useRef(false);
  const idempotencyKeyRef = useRef(generateClientIdempotencyKey());
  const resetIdempotencyKey = () => {
    idempotencyKeyRef.current = generateClientIdempotencyKey();
  };

  const selectedBatch = row.batches.find((b) => b.id === batchId);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitLockRef.current || submitting) return;

    const absQty = Number.parseInt(qtyText.trim(), 10);
    if (!batchId || !selectedBatch) {
      setError("Select a batch.");
      return;
    }
    if (!/^\d+$/.test(qtyText.trim()) || absQty < 1) {
      setError("Enter a whole quantity of at least 1.");
      return;
    }
    if (reason.trim().length < 3) {
      setError("Please enter a reason (at least 3 characters).");
      return;
    }

    const quantityDelta = actionMode === "ADJUST_ADD" ? absQty : -absQty;
    const type =
      actionMode === "DAMAGED_WRITEOFF" ? "DAMAGED_WRITEOFF" : "ADJUSTMENT";

    if (selectedBatch.remainingQty + quantityDelta < 0) {
      setError(
        `Batch ${selectedBatch.batchNumber} only has ${selectedBatch.remainingQty} remaining.`,
      );
      return;
    }
    if (row.stockOnHand + quantityDelta < row.stockReserved) {
      setError(
        `Cannot reduce below ${row.stockReserved} reserved bottles (available: ${row.availableStock}).`,
      );
      return;
    }

    submitLockRef.current = true;
    setSubmitting(true);
    setError(null);

    try {
      const res = await fetch("/api/admin/stock/adjustments", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          batchId,
          type,
          quantityDelta,
          reason: reason.trim(),
          idempotencyKey: idempotencyKeyRef.current,
        }),
      });
      const body = (await res.json().catch(() => null)) as {
        error?: string;
      } | null;

      if (!res.ok) {
        setError(body?.error ?? "Could not save stock adjustment.");
        return;
      }

      await onSaved();
    } catch {
      setError("Network error while saving adjustment. Please retry.");
    } finally {
      submitLockRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <StockDialog
      onClose={onClose}
      title={`Adjust · ${row.productName} ${row.sizeLabel}`}
    >
      <form className="gd-form-stack" method="post" onSubmit={handleSubmit}>
        <p className="gd-field-hint">
          On hand: <strong>{row.stockOnHand}</strong> · Reserved:{" "}
          <strong>{row.stockReserved}</strong> · Available:{" "}
          <strong>{row.availableStock}</strong>
        </p>

        {error ? (
          <div className="gd-alert-error" role="alert">
            {error}
          </div>
        ) : null}

        <div className="gd-field">
          <Label htmlFor="adj-batch">Batch</Label>
          <Select
            disabled={submitting}
            onValueChange={(val) => {
              setBatchId(val);
              resetIdempotencyKey();
            }}
            value={batchId}
          >
            <SelectTrigger className="gd-select-trigger w-full" id="adj-batch">
              <SelectValue placeholder="Choose batch" />
            </SelectTrigger>
            <SelectContent>
              {row.batches.map((b) => (
                <SelectItem key={b.id} value={b.id}>
                  {b.batchNumber} · {b.remainingQty}/{b.initialQty} remaining (
                  {b.filledAtDhaka})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="gd-form-grid">
          <div className="gd-field">
            <Label htmlFor="adj-action">Action</Label>
            <Select
              disabled={submitting}
              onValueChange={(val) => {
                setActionMode(
                  val as "ADJUST_ADD" | "ADJUST_SUB" | "DAMAGED_WRITEOFF",
                );
                resetIdempotencyKey();
              }}
              value={actionMode}
            >
              <SelectTrigger
                className="gd-select-trigger w-full"
                id="adj-action"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ADJUST_SUB">Adjust down (−)</SelectItem>
                <SelectItem value="ADJUST_ADD">Adjust up (+)</SelectItem>
                <SelectItem value="DAMAGED_WRITEOFF">
                  Damaged write-off (−)
                </SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="gd-field">
            <Label htmlFor="adj-qty">Quantity</Label>
            <Input
              className="gd-input"
              disabled={submitting}
              id="adj-qty"
              inputMode="numeric"
              onChange={(event) => {
                setQtyText(event.target.value);
                resetIdempotencyKey();
              }}
              pattern="[0-9]*"
              placeholder="e.g. 2"
              required
              type="text"
              value={qtyText}
            />
          </div>
        </div>

        <div className="gd-field">
          <Label htmlFor="adj-reason">Reason (required)</Label>
          <Textarea
            className="gd-textarea"
            disabled={submitting}
            id="adj-reason"
            maxLength={300}
            onChange={(event) => {
              setReason(event.target.value);
              resetIdempotencyKey();
            }}
            placeholder="Explain why stock is being adjusted or written off"
            required
            rows={3}
            value={reason}
          />
        </div>

        <div className="gd-form-footer">
          <button className="gd-secondary" onClick={onClose} type="button">
            Cancel
          </button>
          <Button className="gd-primary" disabled={submitting} type="submit">
            {submitting ? (
              <>
                <Loader2 aria-hidden="true" className="size-4 animate-spin" />
                Applying…
              </>
            ) : (
              "Apply change"
            )}
          </Button>
        </div>
      </form>
    </StockDialog>
  );
}

function ThresholdDialog({
  row,
  onClose,
  onSaved,
}: {
  row: AdminStockVariantRow;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [limitText, setLimitText] = useState(String(row.lowStockThreshold));
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) return;

    const value = Number.parseInt(limitText.trim(), 10);
    if (!/^\d+$/.test(limitText.trim()) || value < 0 || value > 10_000) {
      setError("Enter a whole number between 0 and 10,000.");
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/admin/stock/variants/${encodeURIComponent(row.variantId)}/threshold`,
        {
          method: "PATCH",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ lowStockThreshold: value }),
        },
      );
      const body = (await res.json().catch(() => null)) as {
        error?: string;
      } | null;
      if (!res.ok) {
        setError(body?.error ?? "Could not update low-stock limit.");
        return;
      }
      await onSaved();
    } catch {
      setError("Network error while saving low-stock limit.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <StockDialog onClose={onClose} title="Low-stock alert limit">
      <form className="gd-form-stack" method="post" onSubmit={handleSubmit}>
        <p className="gd-field-hint">
          {row.productName} · {row.sizeLabel} ({row.sku}). Alert triggers when
          available stock is at or below this number.
        </p>

        {error ? (
          <div className="gd-alert-error" role="alert">
            {error}
          </div>
        ) : null}

        <div className="gd-field">
          <Label htmlFor="threshold-input">Low-stock limit</Label>
          <Input
            className="gd-input"
            disabled={submitting}
            id="threshold-input"
            inputMode="numeric"
            onChange={(event) => setLimitText(event.target.value)}
            pattern="[0-9]*"
            required
            type="text"
            value={limitText}
          />
        </div>

        <div className="gd-form-footer">
          <button className="gd-secondary" onClick={onClose} type="button">
            Cancel
          </button>
          <Button className="gd-primary" disabled={submitting} type="submit">
            {submitting ? (
              <>
                <Loader2 aria-hidden="true" className="size-4 animate-spin" />
                Saving…
              </>
            ) : (
              "Save limit"
            )}
          </Button>
        </div>
      </form>
    </StockDialog>
  );
}
