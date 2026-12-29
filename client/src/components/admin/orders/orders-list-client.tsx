"use client";

import {
  AlertTriangle,
  CircleDollarSign,
  Clock3,
  Filter,
  Loader2,
  PackageCheck,
  Plus,
  RefreshCw,
  Search,
  ShoppingBag,
  Truck,
  X,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import AdminPageHeader from "@/components/admin/admin-page-header";
import { Button } from "@/components/ui/button";
import {
  CHANNEL_LABELS,
  DELIVERY_AREA_LABELS,
  formatAdminBdt,
  formatDhakaDateTime,
  ORDER_STATUS_LABELS,
  ORDER_STATUS_TONE,
  PAYMENT_STATUS_LABELS,
  PAYMENT_STATUS_TONE,
  serializeAdminOrdersFilters,
  type AdminDeliveryArea,
  type AdminDerivedPaymentStatus,
  type AdminOrderChannel,
  type AdminOrdersFilterState,
  type AdminOrdersListResponse,
  type AdminOrderStatus,
} from "@/lib/admin-orders-types";

interface OrdersListClientProps {
  initialData: AdminOrdersListResponse;
  initialFilters: AdminOrdersFilterState;
}

const DEFAULT_FILTERS: AdminOrdersFilterState = {
  q: "",
  status: "ALL",
  paymentStatus: "ALL",
  channel: "ALL",
  deliveryArea: "ALL",
  page: 1,
};

export default function OrdersListClient({
  initialData,
  initialFilters,
}: OrdersListClientProps) {
  const router = useRouter();
  const [data, setData] = useState<AdminOrdersListResponse>(initialData);
  const [filters, setFilters] =
    useState<AdminOrdersFilterState>(initialFilters);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const mountedRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);

  const fetchOrders = useCallback(
    async (nextFilters: AdminOrdersFilterState, syncUrl = true) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      if (syncUrl) {
        const qs = serializeAdminOrdersFilters(nextFilters).toString();
        router.replace(qs ? `/admin/orders?${qs}` : "/admin/orders", {
          scroll: false,
        });
      }

      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams({
          page: String(nextFilters.page),
          pageSize: String(data.pageSize),
          status: nextFilters.status,
          paymentStatus: nextFilters.paymentStatus,
          channel: nextFilters.channel,
          deliveryArea: nextFilters.deliveryArea,
        });
        if (nextFilters.q.trim()) {
          params.set("q", nextFilters.q.trim());
        }

        const res = await fetch(`/api/admin/orders?${params.toString()}`, {
          method: "GET",
          credentials: "same-origin",
          cache: "no-store",
          signal: controller.signal,
        });

        if (!res.ok) {
          throw new Error("Could not load orders from the server.");
        }

        const payload = (await res.json()) as AdminOrdersListResponse;
        if (!controller.signal.aborted) {
          setData(payload);
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          return;
        }
        setError("Could not load orders from the server. Please try again.");
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    },
    [data.pageSize, router],
  );

  useEffect(() => {
    if (!mountedRef.current) {
      mountedRef.current = true;
      return;
    }
    const timer = setTimeout(() => {
      void fetchOrders(filters, true);
    }, 220);
    return () => {
      clearTimeout(timer);
    };
  }, [fetchOrders, filters]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const updateFilter = <K extends keyof AdminOrdersFilterState>(
    key: K,
    value: AdminOrdersFilterState[K],
  ) => {
    setFilters((prev) => ({
      ...prev,
      [key]: value,
      ...(key === "page" ? {} : { page: 1 }),
    }));
  };

  const resetFilters = () => {
    setFilters({ ...DEFAULT_FILTERS });
  };

  const toggleQuickFilter = (patch: Partial<AdminOrdersFilterState>) => {
    setFilters((prev) => {
      const isAlreadyActive = Object.entries(patch).every(
        ([k, v]) => prev[k as keyof AdminOrdersFilterState] === v,
      );
      if (isAlreadyActive) {
        return { ...DEFAULT_FILTERS };
      }
      return {
        ...DEFAULT_FILTERS,
        ...patch,
        page: 1,
      };
    });
  };

  const hasActiveFilters =
    filters.q.trim().length > 0 ||
    filters.status !== "ALL" ||
    filters.paymentStatus !== "ALL" ||
    filters.channel !== "ALL" ||
    filters.deliveryArea !== "ALL";

  const { summary } = data;

  return (
    <>
      <AdminPageHeader
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              className="gd-secondary"
              disabled={loading}
              onClick={() => void fetchOrders(filters, false)}
              type="button"
              variant="outline"
            >
              <RefreshCw
                aria-hidden="true"
                className={loading ? "animate-spin" : undefined}
              />
              Refresh
            </Button>
            <Button asChild className="gd-primary">
              <Link href="/admin/orders/new">
                <Plus aria-hidden="true" />
                New order / Quick sale
              </Link>
            </Button>
          </div>
        }
        description="Review storefront orders, verify bKash/Nagad payments, dispatch Pathao shipments, and record manual or quick sales."
        title="Orders"
      />

      <div className="gd-form-stack">
        {/* Summary KPI Cards (click to filter) */}
        <section aria-label="Order summary" className="gd-metric-grid">
          <button
            aria-pressed={filters.status === "NEW"}
            className="gd-metric text-left transition-transform hover:-translate-y-0.5"
            onClick={() => toggleQuickFilter({ status: "NEW" })}
            style={
              filters.status === "NEW"
                ? { borderColor: "var(--gd-ochre)" }
                : undefined
            }
            type="button"
          >
            <div className="gd-metric-head">
              <span>New orders</span>
              <span aria-hidden="true" className="gd-metric-icon">
                <ShoppingBag />
              </span>
            </div>
            <div className="gd-metric-value">{summary.newCount}</div>
            <div className="gd-metric-foot">Waiting for confirmation</div>
          </button>

          <button
            aria-pressed={filters.paymentStatus === "PENDING_VERIFICATION"}
            className="gd-metric text-left transition-transform hover:-translate-y-0.5"
            onClick={() =>
              toggleQuickFilter({ paymentStatus: "PENDING_VERIFICATION" })
            }
            style={
              filters.paymentStatus === "PENDING_VERIFICATION" ||
              summary.pendingVerificationCount > 0
                ? { borderColor: "var(--gd-coral)" }
                : undefined
            }
            type="button"
          >
            <div className="gd-metric-head">
              <span>Needs verification</span>
              <span
                aria-hidden="true"
                className="gd-metric-icon"
                style={
                  summary.pendingVerificationCount > 0
                    ? { color: "var(--gd-coral)" }
                    : undefined
                }
              >
                <Clock3 />
              </span>
            </div>
            <div
              className="gd-metric-value"
              style={
                summary.pendingVerificationCount > 0
                  ? { color: "var(--gd-coral)" }
                  : undefined
              }
            >
              {summary.pendingVerificationCount}
            </div>
            <div className="gd-metric-foot">Pending bKash / Nagad TrxID</div>
          </button>

          <button
            aria-pressed={filters.status === "CONFIRMED"}
            className="gd-metric text-left transition-transform hover:-translate-y-0.5"
            onClick={() => toggleQuickFilter({ status: "CONFIRMED" })}
            style={
              filters.status === "CONFIRMED"
                ? { borderColor: "var(--gd-teal)" }
                : undefined
            }
            type="button"
          >
            <div className="gd-metric-head">
              <span>To ship</span>
              <span aria-hidden="true" className="gd-metric-icon">
                <PackageCheck />
              </span>
            </div>
            <div className="gd-metric-value">{summary.toShipCount}</div>
            <div className="gd-metric-foot">Confirmed &amp; packed</div>
          </button>

          <button
            aria-pressed={filters.paymentStatus === "DUE_FROM_COURIER"}
            className="gd-metric text-left transition-transform hover:-translate-y-0.5"
            onClick={() =>
              toggleQuickFilter({ paymentStatus: "DUE_FROM_COURIER" })
            }
            style={
              filters.paymentStatus === "DUE_FROM_COURIER"
                ? { borderColor: "var(--gd-ochre)" }
                : undefined
            }
            type="button"
          >
            <div className="gd-metric-head">
              <span>COD due (Pathao)</span>
              <span aria-hidden="true" className="gd-metric-icon">
                <Truck />
              </span>
            </div>
            <div className="gd-metric-value">
              {formatAdminBdt(summary.codDueBdt)}
            </div>
            <div className="gd-metric-foot">Delivered, pending remittance</div>
          </button>

          <button
            aria-pressed={filters.paymentStatus === "DUE_FROM_CUSTOMER"}
            className="gd-metric text-left transition-transform hover:-translate-y-0.5"
            onClick={() =>
              toggleQuickFilter({ paymentStatus: "DUE_FROM_CUSTOMER" })
            }
            style={
              filters.paymentStatus === "DUE_FROM_CUSTOMER"
                ? { borderColor: "var(--gd-coral)" }
                : undefined
            }
            type="button"
          >
            <div className="gd-metric-head">
              <span>Customer due</span>
              <span aria-hidden="true" className="gd-metric-icon">
                <CircleDollarSign />
              </span>
            </div>
            <div className="gd-metric-value">
              {formatAdminBdt(summary.customerDueBdt)}
            </div>
            <div className="gd-metric-foot">Unpaid quick-sale balances</div>
          </button>
        </section>

        {/* Main Orders Panel */}
        <section className="gd-panel">
          <div className="gd-panel-head">
            <div>
              <h2>All orders</h2>
              <p>
                Showing {data.items.length} of {data.total}{" "}
                {data.total === 1 ? "order" : "orders"}
              </p>
            </div>
            {loading ? (
              <span
                aria-live="polite"
                className="inline-flex items-center gap-1.5 text-xs"
                style={{ color: "var(--gd-muted)" }}
              >
                <Loader2 aria-hidden="true" className="size-3.5 animate-spin" />
                Updating…
              </span>
            ) : null}
          </div>

          {/* Search & Filters */}
          <div className="gd-table-tools">
            <label className="gd-filter flex-1 min-w-[200px]">
              <Search aria-hidden="true" />
              <span className="gd-sr">Search orders</span>
              <input
                aria-label="Search by order number, phone, customer name, or tracking"
                onChange={(e) => updateFilter("q", e.target.value)}
                placeholder="Order #, phone, name, or tracking…"
                type="search"
                value={filters.q}
              />
            </label>

            <label className="gd-filter">
              <Filter aria-hidden="true" />
              <span className="gd-sr">Order status</span>
              <select
                aria-label="Filter by order status"
                onChange={(e) =>
                  updateFilter(
                    "status",
                    e.target.value as "ALL" | AdminOrderStatus,
                  )
                }
                value={filters.status}
              >
                <option value="ALL">All statuses</option>
                {(Object.keys(ORDER_STATUS_LABELS) as AdminOrderStatus[]).map(
                  (key) => (
                    <option key={key} value={key}>
                      {ORDER_STATUS_LABELS[key]}
                    </option>
                  ),
                )}
              </select>
            </label>

            <label className="gd-filter">
              <CircleDollarSign aria-hidden="true" />
              <span className="gd-sr">Payment status</span>
              <select
                aria-label="Filter by payment status"
                onChange={(e) =>
                  updateFilter(
                    "paymentStatus",
                    e.target.value as "ALL" | AdminDerivedPaymentStatus,
                  )
                }
                value={filters.paymentStatus}
              >
                <option value="ALL">All payments</option>
                {(
                  Object.keys(
                    PAYMENT_STATUS_LABELS,
                  ) as AdminDerivedPaymentStatus[]
                ).map((key) => (
                  <option key={key} value={key}>
                    {PAYMENT_STATUS_LABELS[key]}
                  </option>
                ))}
              </select>
            </label>

            <label className="gd-filter">
              <ShoppingBag aria-hidden="true" />
              <span className="gd-sr">Channel</span>
              <select
                aria-label="Filter by order channel"
                onChange={(e) =>
                  updateFilter(
                    "channel",
                    e.target.value as "ALL" | AdminOrderChannel,
                  )
                }
                value={filters.channel}
              >
                <option value="ALL">All channels</option>
                {(Object.keys(CHANNEL_LABELS) as AdminOrderChannel[]).map(
                  (key) => (
                    <option key={key} value={key}>
                      {CHANNEL_LABELS[key]}
                    </option>
                  ),
                )}
              </select>
            </label>

            <label className="gd-filter">
              <Truck aria-hidden="true" />
              <span className="gd-sr">Delivery area</span>
              <select
                aria-label="Filter by delivery area"
                onChange={(e) =>
                  updateFilter(
                    "deliveryArea",
                    e.target.value as "ALL" | AdminDeliveryArea,
                  )
                }
                value={filters.deliveryArea}
              >
                <option value="ALL">All areas</option>
                {(Object.keys(DELIVERY_AREA_LABELS) as AdminDeliveryArea[]).map(
                  (key) => (
                    <option key={key} value={key}>
                      {DELIVERY_AREA_LABELS[key]}
                    </option>
                  ),
                )}
              </select>
            </label>

            {hasActiveFilters ? (
              <button
                className="gd-secondary"
                onClick={resetFilters}
                type="button"
              >
                <X aria-hidden="true" />
                Clear
              </button>
            ) : null}
          </div>

          {error ? (
            <div
              className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3 text-xs"
              role="alert"
              style={{
                borderColor: "var(--gd-coral)",
                color: "var(--gd-coral)",
              }}
            >
              <span className="inline-flex items-center gap-2">
                <AlertTriangle aria-hidden="true" className="size-4 shrink-0" />
                {error}
              </span>
              <button
                className="gd-secondary"
                onClick={() => void fetchOrders(filters, false)}
                type="button"
              >
                Retry
              </button>
            </div>
          ) : null}

          {data.items.length === 0 ? (
            <div
              className="mt-4 rounded-2xl border p-8 text-center"
              style={{
                borderColor: "var(--gd-line)",
                background: "var(--gd-inner)",
              }}
            >
              <p className="text-sm font-semibold">
                {hasActiveFilters
                  ? "No orders match these filters"
                  : "No orders recorded yet"}
              </p>
              <p className="mt-1 text-xs" style={{ color: "var(--gd-muted)" }}>
                {hasActiveFilters
                  ? "Try clearing one or more filters to view all orders."
                  : "Orders placed from /checkout or entered manually will appear here."}
              </p>
              {hasActiveFilters ? (
                <button
                  className="gd-secondary mt-3"
                  onClick={resetFilters}
                  type="button"
                >
                  Reset filters
                </button>
              ) : (
                <Link className="gd-primary mt-3" href="/admin/orders/new">
                  <Plus aria-hidden="true" />
                  Create manual / quick sale
                </Link>
              )}
            </div>
          ) : (
            <>
              <div className="gd-table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Order</th>
                      <th>Customer</th>
                      <th>Channel / Area</th>
                      <th>Items</th>
                      <th>Total</th>
                      <th>Status</th>
                      <th>Payment</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.items.map((item) => {
                      const needsVerification =
                        item.paymentSummary.overallStatus ===
                        "PENDING_VERIFICATION";
                      return (
                        <tr
                          key={item.id}
                          style={
                            needsVerification
                              ? {
                                  background:
                                    "color-mix(in srgb, var(--gd-coral) 8%, transparent)",
                                }
                              : undefined
                          }
                        >
                          <td>
                            <Link
                              className="font-mono font-bold hover:underline"
                              href={`/admin/orders/${item.id}`}
                            >
                              {item.orderNumber}
                            </Link>
                            <div
                              className="mt-0.5 text-[11px]"
                              style={{ color: "var(--gd-muted)" }}
                            >
                              {formatDhakaDateTime(item.createdAt)}
                            </div>
                          </td>

                          <td>
                            <div className="font-semibold">
                              {item.shippingName ?? "Walk-in customer"}
                            </div>
                            <div
                              className="mt-0.5 font-mono text-[11px]"
                              style={{ color: "var(--gd-muted)" }}
                            >
                              {item.shippingPhone ?? "Anonymous quick sale"}
                            </div>
                          </td>

                          <td>
                            <div>{CHANNEL_LABELS[item.channel]}</div>
                            <div
                              className="mt-0.5 text-[11px]"
                              style={{ color: "var(--gd-muted)" }}
                            >
                              {DELIVERY_AREA_LABELS[item.deliveryArea]}
                            </div>
                          </td>

                          <td className="tabular-nums">
                            {item.itemCount}{" "}
                            {item.itemCount === 1 ? "line" : "lines"}
                          </td>

                          <td className="tabular-nums">
                            <div className="font-bold">
                              {formatAdminBdt(item.totalBdt)}
                            </div>
                            {item.paymentSummary.paidBdt > 0 &&
                            item.paymentSummary.remainingBdt > 0 ? (
                              <div
                                className="mt-0.5 text-[11px]"
                                style={{ color: "var(--gd-muted)" }}
                              >
                                Paid {formatAdminBdt(item.paymentSummary.paidBdt)}{" "}
                                · Rem{" "}
                                {formatAdminBdt(item.paymentSummary.remainingBdt)}
                              </div>
                            ) : item.paymentSummary.pendingVerificationBdt >
                              0 ? (
                              <div
                                className="mt-0.5 text-[11px] font-semibold"
                                style={{ color: "var(--gd-coral)" }}
                              >
                                Pending{" "}
                                {formatAdminBdt(
                                  item.paymentSummary.pendingVerificationBdt,
                                )}
                              </div>
                            ) : null}
                          </td>

                          <td>
                            <span
                              className="gd-status"
                              data-state={ORDER_STATUS_TONE[item.status]}
                            >
                              <i aria-hidden="true" />
                              {ORDER_STATUS_LABELS[item.status]}
                            </span>
                          </td>

                          <td>
                            <span
                              className="gd-status"
                              data-state={
                                PAYMENT_STATUS_TONE[
                                  item.paymentSummary.overallStatus
                                ]
                              }
                            >
                              <i aria-hidden="true" />
                              {
                                PAYMENT_STATUS_LABELS[
                                  item.paymentSummary.overallStatus
                                ]
                              }
                            </span>
                          </td>

                          <td>
                            <Link
                              className="gd-secondary"
                              href={`/admin/orders/${item.id}`}
                              style={{ minBlockSize: "34px", padding: "4px 12px" }}
                            >
                              {needsVerification ? "Verify" : "View"}
                            </Link>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {data.totalPages > 1 ? (
                <div className="gd-pagination">
                  <span className="text-xs" style={{ color: "var(--gd-muted)" }}>
                    Page {data.page} of {data.totalPages} ({data.total} orders)
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      className="gd-secondary"
                      disabled={data.page <= 1 || loading}
                      onClick={() => updateFilter("page", data.page - 1)}
                      type="button"
                    >
                      Previous
                    </button>
                    <button
                      className="gd-secondary"
                      disabled={data.page >= data.totalPages || loading}
                      onClick={() => updateFilter("page", data.page + 1)}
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
    </>
  );
}
