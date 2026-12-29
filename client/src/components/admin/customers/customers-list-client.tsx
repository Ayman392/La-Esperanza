"use client";

import AdminPageHeader from "@/components/admin/admin-page-header";
import {
  parseAdminCustomersFilters,
  serializeAdminCustomersFilters,
  type AdminCustomerAreaFilter,
  type AdminCustomerListFilter,
  type AdminCustomerListSort,
  type AdminCustomersFilterState,
  type AdminCustomersListResponse,
} from "@/lib/admin-customers-types";
import {
  DELIVERY_AREA_LABELS,
  formatAdminBdt,
  formatDhakaDateTime,
} from "@/lib/admin-orders-types";
import {
  AlertTriangle,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  CircleDollarSign,
  Filter,
  Loader2,
  RefreshCw,
  Repeat,
  Search,
  StickyNote,
  Users,
  X,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

interface CustomersListClientProps {
  initialData: AdminCustomersListResponse;
  initialFilters: AdminCustomersFilterState;
}

export default function CustomersListClient({
  initialData,
  initialFilters,
}: CustomersListClientProps) {
  const router = useRouter();
  const [data, setData] = useState<AdminCustomersListResponse>(initialData);
  const [filters, setFilters] =
    useState<AdminCustomersFilterState>(initialFilters);
  const [searchDraft, setSearchDraft] = useState(initialFilters.q);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isFirstRenderRef = useRef(true);
  const abortRef = useRef<AbortController | null>(null);

  const fetchCustomers = useCallback(
    async (next: AdminCustomersFilterState, syncUrl = true) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setLoading(true);
      setError(null);

      if (syncUrl) {
        const qs = serializeAdminCustomersFilters(next);
        router.replace(qs ? `/admin/customers?${qs}` : "/admin/customers", {
          scroll: false,
        });
      }

      try {
        const params = new URLSearchParams({
          page: String(next.page),
          pageSize: "20",
          filter: next.filter,
          area: next.area,
          sort: next.sort,
        });
        if (next.q.trim()) {
          params.set("q", next.q.trim());
        }

        const res = await fetch(`/api/admin/customers?${params.toString()}`, {
          method: "GET",
          credentials: "same-origin",
          cache: "no-store",
          signal: controller.signal,
        });

        if (!res.ok) {
          const errBody = (await res.json().catch(() => null)) as {
            error?: string;
          } | null;
          throw new Error(
            errBody?.error ?? "Could not load customers from the server.",
          );
        }

        const nextData = (await res.json()) as AdminCustomersListResponse;
        setData(nextData);
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setError(
          err instanceof Error
            ? err.message
            : "Could not load customers. Please try again.",
        );
      } finally {
        setLoading(false);
      }
    },
    [router],
  );

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  // Debounce search input updates
  useEffect(() => {
    if (isFirstRenderRef.current) {
      isFirstRenderRef.current = false;
      return;
    }
    const timer = setTimeout(() => {
      setFilters((prev) => {
        if (prev.q === searchDraft.trim()) return prev;
        const next: AdminCustomersFilterState = {
          ...prev,
          q: searchDraft.trim(),
          page: 1,
        };
        void fetchCustomers(next, true);
        return next;
      });
    }, 250);
    return () => clearTimeout(timer);
  }, [searchDraft, fetchCustomers]);

  const applyFilterUpdate = (patch: Partial<AdminCustomersFilterState>) => {
    const next: AdminCustomersFilterState = {
      ...filters,
      ...patch,
      page: patch.page ?? 1,
    };
    setFilters(next);
    if (patch.q !== undefined) {
      setSearchDraft(patch.q);
    }
    void fetchCustomers(next, true);
  };

  const resetAllFilters = () => {
    const empty = parseAdminCustomersFilters({});
    setFilters(empty);
    setSearchDraft("");
    void fetchCustomers(empty, true);
  };

  const hasActiveFilters =
    filters.q.length > 0 ||
    filters.filter !== "ALL" ||
    filters.area !== "ALL" ||
    filters.sort !== "LAST_ORDER_DESC";

  const { summary } = data;

  return (
    <>
      <AdminPageHeader
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              className="gd-secondary"
              disabled={loading}
              onClick={() => void fetchCustomers(filters, false)}
              type="button"
            >
              <RefreshCw
                aria-hidden="true"
                className={loading ? "animate-spin" : undefined}
              />
              Refresh
            </button>
            <Link className="gd-primary" href="/admin/orders/new">
              New Order
              <ArrowRight aria-hidden="true" />
            </Link>
          </div>
        }
        description="Search buyers by name, phone, or linked email, review lifetime spend, and track open customer dues."
        title="Customers"
      />

      <div className="gd-form-stack">
        {/* Clickable KPI Summary Cards */}
        <section aria-label="Customer summary" className="gd-metric-grid">
          <button
            className="gd-metric text-left transition-transform hover:-translate-y-0.5"
            onClick={resetAllFilters}
            type="button"
          >
            <div className="gd-metric-head">
              <span>Total customers</span>
              <span className="gd-metric-icon">
                <Users aria-hidden="true" />
              </span>
            </div>
            <strong className="gd-metric-value">
              {summary.totalCustomers.toLocaleString("en-US")}
            </strong>
            <span className="gd-metric-caption">All saved customer profiles</span>
          </button>

          <button
            className="gd-metric text-left transition-transform hover:-translate-y-0.5"
            onClick={() =>
              applyFilterUpdate({
                filter: filters.filter === "REPEAT" ? "ALL" : "REPEAT",
              })
            }
            style={
              filters.filter === "REPEAT"
                ? { borderColor: "var(--gd-teal)" }
                : undefined
            }
            type="button"
          >
            <div className="gd-metric-head">
              <span>Repeat buyers</span>
              <span
                className="gd-metric-icon"
                style={{ color: "var(--gd-teal)" }}
              >
                <Repeat aria-hidden="true" />
              </span>
            </div>
            <strong className="gd-metric-value">
              {summary.repeatCustomers.toLocaleString("en-US")}
            </strong>
            <span className="gd-metric-caption">2+ active orders</span>
          </button>

          <button
            className="gd-metric text-left transition-transform hover:-translate-y-0.5"
            onClick={() =>
              applyFilterUpdate({
                filter: filters.filter === "HAS_DUE" ? "ALL" : "HAS_DUE",
                sort: "DUE_DESC",
              })
            }
            style={
              summary.customersWithDue > 0 || filters.filter === "HAS_DUE"
                ? { borderColor: "var(--gd-coral)" }
                : undefined
            }
            type="button"
          >
            <div className="gd-metric-head">
              <span>Customers with due</span>
              <span
                className="gd-metric-icon"
                style={
                  summary.customersWithDue > 0
                    ? { color: "var(--gd-coral)" }
                    : undefined
                }
              >
                <AlertTriangle aria-hidden="true" />
              </span>
            </div>
            <strong
              className="gd-metric-value"
              style={
                summary.customersWithDue > 0
                  ? { color: "var(--gd-coral)" }
                  : undefined
              }
            >
              {summary.customersWithDue.toLocaleString("en-US")}
            </strong>
            <span className="gd-metric-caption">Unsettled customer balances</span>
          </button>

          <button
            className="gd-metric text-left transition-transform hover:-translate-y-0.5"
            onClick={() =>
              applyFilterUpdate({
                filter: "HAS_DUE",
                sort: "DUE_DESC",
              })
            }
            style={
              summary.totalDueFromCustomersBdt > 0
                ? { borderColor: "var(--gd-coral)" }
                : undefined
            }
            type="button"
          >
            <div className="gd-metric-head">
              <span>Total customer due</span>
              <span
                className="gd-metric-icon"
                style={
                  summary.totalDueFromCustomersBdt > 0
                    ? { color: "var(--gd-coral)" }
                    : undefined
                }
              >
                <CircleDollarSign aria-hidden="true" />
              </span>
            </div>
            <strong
              className="gd-metric-value"
              style={
                summary.totalDueFromCustomersBdt > 0
                  ? { color: "var(--gd-coral)" }
                  : undefined
              }
            >
              {formatAdminBdt(summary.totalDueFromCustomersBdt)}
            </strong>
            <span className="gd-metric-caption">Open DUE_FROM_CUSTOMER total</span>
          </button>
        </section>

        {/* Main Customers Directory Panel */}
        <section className="gd-panel">
          <div className="gd-panel-head">
            <div>
              <h2>Customer directory</h2>
              <p>
                {data.total.toLocaleString("en-US")}{" "}
                {data.total === 1 ? "customer" : "customers"}
                {hasActiveFilters ? " matching current filters" : ""}
              </p>
            </div>

            <div className="gd-table-tools">
              <label className="gd-search">
                <Search aria-hidden="true" />
                <input
                  aria-label="Search customers by name, phone, or email"
                  className="w-44 sm:w-56"
                  onChange={(e) => setSearchDraft(e.target.value)}
                  placeholder="Name, phone, or email…"
                  type="search"
                  value={searchDraft}
                />
              </label>

              <label className="gd-filter">
                <Filter aria-hidden="true" />
                <select
                  aria-label="Filter customer segment"
                  onChange={(e) =>
                    applyFilterUpdate({
                      filter: e.target.value as AdminCustomerListFilter,
                    })
                  }
                  value={filters.filter}
                >
                  <option value="ALL">All customers</option>
                  <option value="HAS_DUE">Has due balance</option>
                  <option value="REPEAT">Repeat buyers (2+)</option>
                </select>
              </label>

              <label className="gd-filter">
                <select
                  aria-label="Filter by delivery area"
                  onChange={(e) =>
                    applyFilterUpdate({
                      area: e.target.value as AdminCustomerAreaFilter,
                    })
                  }
                  value={filters.area}
                >
                  <option value="ALL">All areas</option>
                  <option value="INSIDE_DHAKA">Inside Dhaka</option>
                  <option value="OUTSIDE_DHAKA">Outside Dhaka</option>
                  <option value="IN_PERSON">In-Person</option>
                </select>
              </label>

              <label className="gd-filter">
                <select
                  aria-label="Sort customers"
                  onChange={(e) =>
                    applyFilterUpdate({
                      sort: e.target.value as AdminCustomerListSort,
                    })
                  }
                  value={filters.sort}
                >
                  <option value="LAST_ORDER_DESC">Latest order</option>
                  <option value="TOTAL_SPENT_DESC">Highest spend</option>
                  <option value="DUE_DESC">Highest due</option>
                  <option value="ORDERS_DESC">Most orders</option>
                  <option value="CREATED_DESC">Newest customer</option>
                </select>
              </label>

              {hasActiveFilters ? (
                <button
                  className="gd-row-btn"
                  onClick={resetAllFilters}
                  type="button"
                >
                  <X aria-hidden="true" className="size-3.5" />
                  Clear
                </button>
              ) : null}
            </div>
          </div>

          {error ? (
            <div
              className="gd-alert-error mb-3 flex flex-wrap items-center justify-between gap-3"
              role="alert"
            >
              <span>{error}</span>
              <button
                className="gd-row-btn"
                onClick={() => void fetchCustomers(filters, false)}
                type="button"
              >
                Retry
              </button>
            </div>
          ) : null}

          {loading && data.items.length === 0 ? (
            <p className="gd-empty flex items-center gap-2" role="status">
              <Loader2 aria-hidden="true" className="size-4 animate-spin" />
              Loading customers…
            </p>
          ) : data.items.length === 0 ? (
            <div className="gd-empty flex flex-wrap items-center justify-between gap-3">
              <span>
                {hasActiveFilters
                  ? "No customers match your search or filter criteria."
                  : "No customer records yet. Customers are created automatically when orders with a phone number are placed."}
              </span>
              {hasActiveFilters ? (
                <button
                  className="gd-row-btn"
                  onClick={resetAllFilters}
                  type="button"
                >
                  Clear filters
                </button>
              ) : null}
            </div>
          ) : (
            <>
              <div
                className="gd-table-scroll"
                style={{ opacity: loading ? 0.65 : 1 }}
              >
                <table>
                  <thead>
                    <tr>
                      <th>Customer</th>
                      <th>Phone</th>
                      <th>Default area</th>
                      <th>Active orders</th>
                      <th>Lifetime spend</th>
                      <th>Customer due</th>
                      <th>Last order</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.items.map((customer) => (
                      <tr key={customer.id}>
                        <td>
                          <div className="flex flex-col gap-0.5">
                            <span className="inline-flex items-center gap-1.5 font-bold">
                              <Link
                                className="hover:underline"
                                href={`/admin/customers/${customer.id}`}
                              >
                                {customer.name}
                              </Link>
                              {customer.notes ? (
                                <span
                                  aria-label="Has internal note"
                                  title={customer.notes}
                                >
                                  <StickyNote
                                    aria-hidden="true"
                                    className="size-3.5"
                                    style={{ color: "var(--gd-ochre)" }}
                                  />
                                </span>
                              ) : null}
                            </span>
                            {customer.email ? (
                              <span
                                className="text-[10px] font-normal"
                                style={{ color: "var(--gd-muted)" }}
                              >
                                {customer.email}
                              </span>
                            ) : null}
                          </div>
                        </td>
                        <td className="font-mono">{customer.phone}</td>
                        <td>
                          {customer.defaultArea
                            ? DELIVERY_AREA_LABELS[customer.defaultArea]
                            : "—"}
                        </td>
                        <td>
                          <div className="inline-flex items-center gap-1.5">
                            <span className="font-semibold tabular-nums">
                              {customer.orderCount}
                            </span>
                            {customer.orderCount >= 2 ? (
                              <span className="gd-status" data-state="teal">
                                <i />
                                Repeat
                              </span>
                            ) : null}
                          </div>
                        </td>
                        <td className="font-semibold tabular-nums">
                          {formatAdminBdt(customer.totalSpentBdt)}
                        </td>
                        <td>
                          {customer.dueBalanceBdt > 0 ? (
                            <span className="gd-status" data-state="coral">
                              <i />
                              {formatAdminBdt(customer.dueBalanceBdt)}
                            </span>
                          ) : (
                            <span style={{ color: "var(--gd-muted)" }}>—</span>
                          )}
                        </td>
                        <td style={{ color: "var(--gd-muted)" }}>
                          {customer.lastOrderAt
                            ? formatDhakaDateTime(customer.lastOrderAt)
                            : "—"}
                        </td>
                        <td>
                          <Link
                            className="gd-row-btn"
                            href={`/admin/customers/${customer.id}`}
                          >
                            View
                            <ArrowRight aria-hidden="true" className="size-3" />
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="gd-pagination">
                <span>
                  Page {data.page} of {data.totalPages} ({data.total} total)
                </span>
                <div className="gd-row-actions">
                  <button
                    className="gd-row-btn"
                    disabled={loading || data.page <= 1}
                    onClick={() =>
                      applyFilterUpdate({ page: Math.max(1, data.page - 1) })
                    }
                    type="button"
                  >
                    <ChevronLeft aria-hidden="true" className="size-3.5" />
                    Prev
                  </button>
                  <button
                    className="gd-row-btn"
                    disabled={loading || data.page >= data.totalPages}
                    onClick={() =>
                      applyFilterUpdate({
                        page: Math.min(data.totalPages, data.page + 1),
                      })
                    }
                    type="button"
                  >
                    Next
                    <ChevronRight aria-hidden="true" className="size-3.5" />
                  </button>
                </div>
              </div>
            </>
          )}
        </section>
      </div>
    </>
  );
}
