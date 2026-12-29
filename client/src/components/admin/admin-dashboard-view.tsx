"use client";

import { useGSAP } from "@gsap/react";
import { gsap } from "gsap";
import {
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  Banknote,
  Clock3,
  Filter,
  Loader2,
  MessageSquareQuote,
  PackageCheck,
  Receipt,
  RefreshCw,
  Search,
  ShieldCheck,
  ShoppingBag,
  Sparkles,
  TrendingUp,
  TriangleAlert,
  Truck,
  Users,
  Wallet,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  type CSSProperties,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  type CountFormat,
  formatMetricCount,
  formatTaka,
  formatWholeNumber,
} from "@/lib/admin-format";
import {
  CHANNEL_LABELS,
  ORDER_STATUS_LABELS,
  PAYMENT_STATUS_LABELS,
  type AdminDerivedPaymentStatus,
} from "@/lib/admin-orders-types";
import {
  ADMIN_OVERVIEW_RANGE_LABELS,
  ADMIN_OVERVIEW_RANGES,
  ADMIN_OVERVIEW_SALES_TITLES,
  type AdminOverviewDailyPoint,
  type AdminOverviewRange,
  type AdminOverviewRecentOrder,
  type AdminOverviewResponse,
} from "@/lib/admin-overview-types";
import AdminMetricCard, { MetricCounter } from "./admin-metric-card";
import AdminPageHeader from "./admin-page-header";

gsap.registerPlugin(useGSAP);

type ChartTone = "coral" | "ink" | "teal" | "ochre";

function Panel({
  title,
  subtitle,
  action,
  className = "",
  children,
}: {
  title: string;
  subtitle?: string;
  action?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={`gd-panel ${className}`} data-gd-enter>
      <header className="gd-panel-head">
        <div>
          <h2>{title}</h2>
          {subtitle ? <p>{subtitle}</p> : null}
        </div>
        {action}
      </header>
      {children}
    </section>
  );
}

function Legend({
  entries,
}: {
  entries: readonly { label: string; tone: ChartTone }[];
}) {
  return (
    <div className="gd-legend">
      {entries.map(({ label, tone }) => (
        <span key={label}>
          <i aria-hidden="true" data-tone={tone} />
          {label}
        </span>
      ))}
    </div>
  );
}

function shouldShowTickLabel(index: number, total: number): boolean {
  if (total <= 7) return true;
  if (index === 0 || index === total - 1) return true;
  const step = total > 20 ? 5 : 3;
  if (total - 1 - index < Math.ceil(step / 2)) return false;
  return index % step === 0;
}

function DailySalesChart({
  items,
  labels,
  tones,
}: {
  items: readonly AdminOverviewDailyPoint[];
  labels: readonly [string, string];
  tones: readonly [ChartTone, ChartTone];
}) {
  const [active, setActive] = useState<number | null>(null);
  const highestDay = Math.max(0, ...items.map((item) => item.totalSalesBdt));
  const max = Math.max(1, highestDay) * 1.11;
  const selected = active === null ? undefined : items[active];
  const isDense = items.length > 10;

  return (
    <figure aria-label="Daily sales by day" className="gd-stack">
      <div className="gd-stack-meta">
        <Legend
          entries={[
            { label: labels[0], tone: tones[0] },
            { label: labels[1], tone: tones[1] },
          ]}
        />
        {selected ? (
          <span className="gd-chart-readout">
            {selected.label} · {formatTaka(selected.totalSalesBdt)} (
            {selected.orderCount}{" "}
            {selected.orderCount === 1 ? "order" : "orders"})
          </span>
        ) : highestDay === 0 ? (
          <span className="gd-chart-readout">No sales in chart window</span>
        ) : null}
      </div>
      <div
        className="gd-stack-plot"
        data-dense={isDense ? "true" : "false"}
        onMouseLeave={() => setActive(null)}
        style={{ "--gd-series-count": Math.max(1, items.length) } as CSSProperties}
      >
        {items.map((item, index) => {
          const total = item.paidBdt + item.pendingBdt;
          const heightPct = total > 0 ? Math.max(3, (total / max) * 100) : 0;
          const showLabel = shouldShowTickLabel(index, items.length);

          return (
            <button
              aria-label={`${item.dateDhaka}: ${formatTaka(item.totalSalesBdt)} total, ${formatTaka(item.paidBdt)} ${labels[0]}, ${formatTaka(item.pendingBdt)} ${labels[1]} (${item.orderCount} ${item.orderCount === 1 ? "order" : "orders"})`}
              aria-pressed={active === index}
              className="gd-stack-column"
              key={item.dateDhaka}
              onBlur={() => setActive(null)}
              onClick={() => setActive(index)}
              onFocus={() => setActive(index)}
              onMouseEnter={() => setActive(index)}
              type="button"
            >
              <span aria-hidden="true" className="gd-stack-track">
                {total > 0 ? (
                  <span
                    className="gd-stack-bar"
                    style={{ height: `${heightPct}%` }}
                  >
                    {item.pendingBdt > 0 ? (
                      <i
                        data-tone={tones[1]}
                        style={{ flexGrow: item.pendingBdt }}
                      />
                    ) : null}
                    {item.paidBdt > 0 ? (
                      <i
                        data-tone={tones[0]}
                        style={{ flexGrow: item.paidBdt }}
                      />
                    ) : null}
                  </span>
                ) : null}
              </span>
              <span aria-hidden="true" className="gd-stack-label">
                {showLabel ? item.label : "\u00A0"}
              </span>
            </button>
          );
        })}
      </div>
    </figure>
  );
}

function paymentBadgeTone(status: AdminDerivedPaymentStatus): "teal" | "coral" | "ink" {
  if (status === "PAID") return "teal";
  if (
    status === "PENDING_VERIFICATION" ||
    status === "DUE_FROM_CUSTOMER" ||
    status === "DUE_FROM_COURIER" ||
    status === "REFUNDED"
  ) {
    return "coral";
  }
  return "ink";
}

const RECENT_FILTER_OPTIONS = [
  { value: "ALL", label: "All orders" },
  { value: "PENDING_VERIFICATION", label: "Needs review" },
  { value: "PAID", label: "Paid" },
  { value: "DUE_FROM_COURIER", label: "COD due" },
  { value: "DUE_FROM_CUSTOMER", label: "Customer due" },
  { value: "UNPAID", label: "Unpaid / partial" },
] as const;

function RecentOrdersPanel({
  orders,
}: {
  orders: readonly AdminOverviewRecentOrder[];
}) {
  const [query, setQuery] = useState("");
  const [paymentFilter, setPaymentFilter] = useState<string>("ALL");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return orders.filter((item) => {
      const matchesQuery =
        q.length === 0 ||
        `${item.orderNumber} ${item.customerName} ${CHANNEL_LABELS[item.channel]} ${ORDER_STATUS_LABELS[item.status]}`
          .toLowerCase()
          .includes(q);

      const matchesFilter =
        paymentFilter === "ALL"
          ? true
          : paymentFilter === "UNPAID"
            ? item.paymentStatus === "UNPAID" ||
              item.paymentStatus === "PARTIALLY_PAID"
            : item.paymentStatus === paymentFilter;

      return matchesQuery && matchesFilter;
    });
  }, [orders, query, paymentFilter]);

  return (
    <Panel
      action={
        <div className="gd-table-tools">
          <label className="gd-search">
            <Search aria-hidden="true" />
            <input
              aria-label="Search recent orders"
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search orders"
              type="search"
              value={query}
            />
          </label>
          <label className="gd-filter">
            <Filter aria-hidden="true" />
            <select
              aria-label="Filter recent orders"
              onChange={(event) => setPaymentFilter(event.target.value)}
              value={paymentFilter}
            >
              {RECENT_FILTER_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          <Link className="gd-row-btn" href="/admin/orders">
            View all <ArrowRight aria-hidden="true" className="size-3" />
          </Link>
        </div>
      }
      className="gd-activity"
      subtitle="Latest 10 orders across all channels"
      title="Recent orders"
    >
      {orders.length === 0 ? (
        <p className="gd-empty" role="status">
          No orders recorded yet. Orders from the storefront, social channels,
          and quick sales will appear here.
        </p>
      ) : (
        <>
          <div className="gd-table-scroll">
            <table>
              <thead>
                <tr>
                  <th scope="col">Order</th>
                  <th scope="col">Customer</th>
                  <th scope="col">Channel</th>
                  <th scope="col">Order status</th>
                  <th scope="col">Payment</th>
                  <th scope="col">Amount</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <Link
                        className="gd-order-link"
                        href={`/admin/orders/${item.id}`}
                      >
                        {item.orderNumber}
                      </Link>
                    </td>
                    <td>{item.customerName}</td>
                    <td>{CHANNEL_LABELS[item.channel]}</td>
                    <td>{ORDER_STATUS_LABELS[item.status]}</td>
                    <td>
                      <span
                        className="gd-status"
                        data-state={paymentBadgeTone(item.paymentStatus)}
                      >
                        <i aria-hidden="true" />
                        {PAYMENT_STATUS_LABELS[item.paymentStatus]}
                      </span>
                    </td>
                    <td>{formatTaka(item.totalBdt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {filtered.length === 0 ? (
            <p className="gd-empty" role="status">
              No matching orders for that search or filter.
            </p>
          ) : null}
        </>
      )}
    </Panel>
  );
}

interface AdminDashboardViewProps {
  initialData: AdminOverviewResponse;
}

export default function AdminDashboardView({
  initialData,
}: AdminDashboardViewProps) {
  const router = useRouter();
  const [data, setData] = useState<AdminOverviewResponse>(initialData);
  const [range, setRange] = useState<AdminOverviewRange>(initialData.range);
  const [loadingRange, setLoadingRange] = useState(false);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const loadRange = useCallback(
    async (nextRange: AdminOverviewRange, syncUrl: boolean) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setRange(nextRange);
      setLoadingRange(true);
      setFetchError(null);

      if (syncUrl) {
        const nextUrl =
          nextRange === "30d" ? "/admin" : `/admin?range=${nextRange}`;
        router.replace(nextUrl, { scroll: false });
      }

      try {
        const res = await fetch(`/api/admin/overview?range=${nextRange}`, {
          method: "GET",
          credentials: "same-origin",
          cache: "no-store",
          signal: controller.signal,
        });

        if (!res.ok) {
          throw new Error("Could not refresh dashboard metrics.");
        }

        const nextData = (await res.json()) as AdminOverviewResponse;
        if (!controller.signal.aborted) {
          setData(nextData);
          setLoadingRange(false);
        }
      } catch (err) {
        if (controller.signal.aborted) return;
        setFetchError(
          err instanceof Error
            ? err.message
            : "Could not reach the server to refresh dashboard metrics.",
        );
        setLoadingRange(false);
      }
    },
    [router],
  );

  useGSAP(
    () => {
      const layer = gridRef.current;
      if (!layer) return;

      const counts = layer.querySelectorAll<HTMLElement>("[data-gd-count]");
      gsap.set(layer, { clearProps: "opacity,filter" });

      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        counts.forEach((el) => {
          const fmt = (el.dataset.format as CountFormat) ?? "number";
          el.textContent = formatMetricCount[fmt](Number(el.dataset.gdCount));
        });
        return;
      }

      const animate = gsap.timeline({ defaults: { ease: "power2.out" } });
      animate.fromTo(
        layer,
        { opacity: 0 },
        {
          opacity: 1,
          clearProps: "opacity",
          duration: 0.15,
        },
        0,
      );

      const bars = layer.querySelectorAll(".gd-stack-bar");
      const meters = layer.querySelectorAll(".gd-fill");

      if (bars.length > 0) {
        animate.from(
          bars,
          { scaleY: 0, stagger: 0.015, duration: 0.28, clearProps: "transform" },
          0.04,
        );
      }
      if (meters.length > 0) {
        animate.from(
          meters,
          { scaleX: 0, duration: 0.32, clearProps: "transform" },
          0.05,
        );
      }

      counts.forEach((el, index) => {
        const value = Number(el.dataset.gdCount);
        const fmt = (el.dataset.format as CountFormat) ?? "number";
        const format = formatMetricCount[fmt];
        const counter = { value: 0 };
        animate.to(
          counter,
          {
            value,
            duration: 0.4,
            onUpdate: () => {
              el.textContent = format(counter.value);
            },
          },
          0.03 + index * 0.012,
        );
      });
    },
    { scope: gridRef, dependencies: [data], revertOnUpdate: true },
  );

  const { sales, today, cashFlow, dues, partners, actionQueue, dailySeries } =
    data;

  const todayDelta = today.ordersCount - today.yesterdayOrdersCount;
  const todayDeltaLabel =
    todayDelta > 0
      ? `+${todayDelta}`
      : todayDelta < 0
        ? `−${Math.abs(todayDelta)}`
        : "0";

  const codDenominator = dues.dueFromCourierBdt + dues.codSettledInRangeBdt;
  const codRatio =
    codDenominator > 0
      ? Math.min(100, Math.round((dues.dueFromCourierBdt / codDenominator) * 100))
      : 0;

  const expensesHref =
    data.period.fromDhaka !== null
      ? `/admin/expenses?from=${data.period.fromDhaka}&to=${data.period.toDhaka}`
      : "/admin/expenses";

  const chartSubtitle =
    data.range === "today"
      ? "Paid & pending · last 7 days (Dhaka)"
      : data.range === "all"
        ? "Paid & pending · last 30 days (Dhaka)"
        : `Paid & pending · ${data.period.chartFromDhaka} to ${data.period.chartToDhaka}`;

  const totalMarginOrders =
    cashFlow.grossMargin.costedOrderCount +
    cashFlow.grossMargin.uncostedOrderCount;

  return (
    <>
      <AdminPageHeader
        actions={
          <>
            {loadingRange ? (
              <span className="gd-sample-pill" role="status">
                <Loader2 aria-hidden="true" className="size-3.5 animate-spin" />
                Updating…
              </span>
            ) : null}
            <div
              aria-label="Reporting period"
              className="gd-period"
              role="group"
            >
              {ADMIN_OVERVIEW_RANGES.map((item) => (
                <button
                  aria-pressed={item === range}
                  disabled={loadingRange && item === range}
                  key={item}
                  onClick={() => {
                    if (item !== range) {
                      void loadRange(item, true);
                    }
                  }}
                  type="button"
                >
                  {ADMIN_OVERVIEW_RANGE_LABELS[item]}
                </button>
              ))}
            </div>
          </>
        }
        description="Live sales, cash flow, courier & customer dues, stock alerts, and order queue (Asia/Dhaka)."
        title="Dashboard"
      />

      {fetchError ? (
        <div
          className="gd-panel mb-3 flex flex-wrap items-center justify-between gap-3"
          role="alert"
        >
          <span className="text-xs font-semibold">{fetchError}</span>
          <button
            className="gd-row-btn"
            onClick={() => void loadRange(range, false)}
            type="button"
          >
            <RefreshCw aria-hidden="true" className="size-3" />
            Retry
          </button>
        </div>
      ) : null}

      <div className="gd-overview-stack" ref={gridRef}>
        {/* Primary GlassyDashboard Command Grid */}
        <div className="gd-command-grid">
          <Panel
            action={<span className="gd-unit">BDT ৳</span>}
            className="gd-balance"
            title={ADMIN_OVERVIEW_SALES_TITLES[data.range]}
          >
            <div className="gd-balance-number">
              <MetricCounter format="taka" value={sales.totalSalesBdt} />
            </div>
            <div className="gd-balance-change">
              {sales.salesChangePct !== null ? (
                <>
                  <span
                    className="gd-delta"
                    data-attention={sales.salesChangePct < 0}
                  >
                    {sales.salesChangePct < 0 ? (
                      <ArrowDownRight aria-hidden="true" />
                    ) : (
                      <ArrowUpRight aria-hidden="true" />
                    )}
                    {sales.salesChangePct > 0
                      ? `+${sales.salesChangePct}%`
                      : `${sales.salesChangePct}%`}
                  </span>
                  <span>
                    vs prior period ({formatTaka(sales.priorPeriodSalesBdt ?? 0)})
                  </span>
                </>
              ) : (
                <span>
                  {formatWholeNumber(sales.orderCount)}{" "}
                  {sales.orderCount === 1 ? "active order" : "active orders"} ·
                  excl. cancelled &amp; returned
                </span>
              )}
            </div>
            <div className="gd-balance-actions">
              <Link className="gd-primary" href="/admin/orders">
                View orders <ArrowUpRight aria-hidden="true" />
              </Link>
              <Link className="gd-secondary" href="/admin/orders/new">
                New order <ArrowRight aria-hidden="true" />
              </Link>
            </div>
            <div aria-label="Sales channels" className="gd-streams">
              <div>
                <span>Storefront</span>
                <strong>{formatTaka(sales.channels.storefrontBdt)}</strong>
              </div>
              <div>
                <span>Social</span>
                <strong>{formatTaka(sales.channels.socialBdt)}</strong>
              </div>
              <div>
                <span>Quick sale</span>
                <strong>{formatTaka(sales.channels.quickSaleBdt)}</strong>
              </div>
            </div>
          </Panel>

          <div className="gd-summary">
            <Link
              aria-label="Open Orders"
              className="gd-metric-link"
              href="/admin/orders"
            >
              <AdminMetricCard
                change={todayDeltaLabel}
                detail={`vs yesterday · ${formatTaka(today.salesBdt)} today`}
                icon={<ShoppingBag />}
                title="Today's orders"
                tone="teal"
                value={today.ordersCount}
              />
            </Link>

            <Link
              aria-label="View orders with pending payment verification"
              className="gd-metric-link"
              href="/admin/orders?paymentStatus=PENDING_VERIFICATION"
            >
              <AdminMetricCard
                detail={
                  actionQueue.pendingVerificationPaymentsCount > 0
                    ? `${formatTaka(actionQueue.pendingVerificationBdt)} bKash/Nagad`
                    : "All manual payments checked"
                }
                icon={<Clock3 />}
                title="Pending payments"
                tone={
                  actionQueue.pendingVerificationPaymentsCount > 0
                    ? "coral"
                    : undefined
                }
                value={actionQueue.pendingVerificationPaymentsCount}
              />
            </Link>

            <Link
              aria-label="View confirmed orders awaiting packing and delivery"
              className="gd-metric-link"
              href="/admin/orders?status=CONFIRMED"
            >
              <AdminMetricCard
                detail={`${actionQueue.confirmedOrdersCount} conf · ${actionQueue.packedOrdersCount} packed · ${actionQueue.inTransitOrdersCount} transit`}
                icon={<Truck />}
                title="Pending deliveries"
                tone={
                  actionQueue.pendingDeliveriesCount > 0 ? "coral" : undefined
                }
                value={actionQueue.pendingDeliveriesCount}
              />
            </Link>

            <Link
              aria-label="View low stock items in Stock"
              className="gd-metric-link"
              href="/admin/stock?lowStockOnly=true"
            >
              <AdminMetricCard
                detail={
                  actionQueue.lowStockCount === 0
                    ? "All active sizes healthy"
                    : "Active sizes at/below limit"
                }
                icon={<TriangleAlert />}
                title="Low stock"
                tone={actionQueue.lowStockCount > 0 ? "coral" : undefined}
                value={actionQueue.lowStockCount}
              />
            </Link>
          </div>

          <Panel
            className="gd-command-chart"
            subtitle={chartSubtitle}
            title="Daily sales"
          >
            <DailySalesChart
              items={dailySeries}
              labels={["Paid", "Pending"]}
              tones={["ink", "teal"]}
            />
          </Panel>

          <div className="gd-command-side">
            <Panel
              action={
                <Link
                  aria-label="View orders with COD due from courier"
                  className="gd-icon-button"
                  href="/admin/orders?paymentStatus=DUE_FROM_COURIER"
                >
                  <ArrowUpRight aria-hidden="true" />
                </Link>
              }
              className="gd-capacity"
              subtitle="Open courier remittances"
              title="COD due"
            >
              <div
                aria-label="Cash on delivery due from courier"
                aria-valuemax={Math.max(1, codDenominator)}
                aria-valuemin={0}
                aria-valuenow={dues.dueFromCourierBdt}
                className="gd-capacity-track"
                role="meter"
              >
                <span className="gd-fill" style={{ width: `${codRatio}%` }} />
              </div>
              <div className="gd-capacity-label">
                <span>
                  <strong>{formatTaka(dues.dueFromCourierBdt)}</strong> due (
                  {dues.dueFromCourierCount})
                </span>
                <span>
                  {formatTaka(dues.codSettledInRangeBdt)} settled in period
                </span>
              </div>
            </Panel>

            <Panel
              className="gd-approvals"
              subtitle="Manual bKash & Nagad review"
              title="Payments to verify"
            >
              <div className="gd-approval-content">
                <span className="gd-list-icon">
                  <ShieldCheck aria-hidden="true" />
                </span>
                <div>
                  <strong>
                    {actionQueue.pendingVerificationPaymentsCount} awaiting
                    check
                  </strong>
                  <small>
                    {actionQueue.pendingVerificationPaymentsCount > 0
                      ? `${formatTaka(actionQueue.pendingVerificationBdt)} ready for owner review`
                      : "No pending transaction IDs"}
                  </small>
                </div>
                <Link
                  aria-label="Open Orders filtered to Pending Verification"
                  className="gd-icon-button"
                  href="/admin/orders?paymentStatus=PENDING_VERIFICATION"
                >
                  <ArrowUpRight aria-hidden="true" />
                </Link>
              </div>
            </Panel>
          </div>

          <RecentOrdersPanel orders={data.recentOrders} />
        </div>

        {/* Money & Cash Flow Strip */}
        <div className="gd-metric-grid">
          <article
            className="gd-metric"
            data-gd-enter
            data-tone={cashFlow.netCashProfitBdt < 0 ? "coral" : undefined}
          >
            <div className="gd-metric-head">
              <span>Net cash profit</span>
              <span aria-hidden="true" className="gd-metric-icon">
                <Banknote />
              </span>
            </div>
            <strong className="gd-metric-value">
              <MetricCounter format="taka" value={cashFlow.netCashProfitBdt} />
            </strong>
            <div className="gd-metric-caption">
              <span>
                Collected {formatTaka(cashFlow.verifiedCollectedBdt)} − Refunds{" "}
                {formatTaka(cashFlow.refundedBdt)} − Exp.{" "}
                {formatTaka(cashFlow.expensesTotalBdt)}
              </span>
            </div>
          </article>

          <Link
            aria-label="View expenses for this reporting period"
            className="gd-metric-link"
            href={expensesHref}
          >
            <AdminMetricCard
              detail={`Business cash ${formatTaka(cashFlow.businessCashExpensesBdt)} · Personal ${formatTaka(cashFlow.partnerPersonalExpensesBdt)}`}
              format="taka"
              icon={<Receipt />}
              title="Expenses"
              value={cashFlow.expensesTotalBdt}
            />
          </Link>

          <Link
            aria-label="View customers with open due balances"
            className="gd-metric-link"
            href="/admin/customers?filter=HAS_DUE"
          >
            <AdminMetricCard
              detail={
                dues.dueFromCustomerBdt > 0
                  ? `${dues.dueFromCustomerCount} open across ${dues.customersWithDueCount} ${dues.customersWithDueCount === 1 ? "customer" : "customers"}`
                  : "No open customer dues"
              }
              format="taka"
              icon={<Users />}
              title="Customer dues"
              tone={dues.dueFromCustomerBdt > 0 ? "coral" : undefined}
              value={dues.dueFromCustomerBdt}
            />
          </Link>

          <article className="gd-metric" data-gd-enter>
            <div className="gd-metric-head">
              <span>Product gross margin</span>
              <span aria-hidden="true" className="gd-metric-icon">
                <TrendingUp />
              </span>
            </div>
            {totalMarginOrders === 0 ? (
              <strong className="gd-metric-value">{formatTaka(0)}</strong>
            ) : cashFlow.grossMargin.costedOrderCount === 0 ? (
              <strong className="gd-metric-value">Cost incomplete</strong>
            ) : (
              <strong className="gd-metric-value">
                <MetricCounter
                  format="taka"
                  value={cashFlow.grossMargin.grossMarginBdt}
                />
              </strong>
            )}
            <div className="gd-metric-caption">
              <span>
                {totalMarginOrders === 0
                  ? "No active orders in period"
                  : cashFlow.grossMargin.uncostedOrderCount > 0
                    ? `${cashFlow.grossMargin.costedOrderCount}/${totalMarginOrders} orders costed · excl. delivery, incl. bundles & free testers`
                    : `${cashFlow.grossMargin.costedOrderCount} costed · rev ${formatTaka(cashFlow.grossMargin.costedRevenueBdt)} − COGS ${formatTaka(cashFlow.grossMargin.costedCogsBdt)}`}
              </span>
            </div>
          </article>
        </div>

        {/* Bottom 2-Column Operational Queues & Partner Cash Position */}
        <div className="gd-overview-bottom">
          <Panel
            subtitle="Live operational counts across orders, stock, and reviews"
            title="Action queue"
          >
            <div className="gd-queue-list">
              <Link
                className="gd-queue-row"
                data-attention={actionQueue.newOrdersCount > 0}
                href="/admin/orders?status=NEW"
              >
                <span className="gd-queue-row-main">
                  <span className="gd-list-icon">
                    <ShoppingBag aria-hidden="true" />
                  </span>
                  <span className="gd-queue-row-text">
                    <strong>New orders awaiting confirmation</strong>
                    <small>Review order &amp; confirm advance payment</small>
                  </span>
                </span>
                <span
                  className="gd-queue-badge"
                  data-tone={actionQueue.newOrdersCount > 0 ? "coral" : "teal"}
                >
                  {actionQueue.newOrdersCount}
                </span>
              </Link>

              <Link
                className="gd-queue-row"
                data-attention={actionQueue.confirmedOrdersCount > 0}
                href="/admin/orders?status=CONFIRMED"
              >
                <span className="gd-queue-row-main">
                  <span className="gd-list-icon">
                    <PackageCheck aria-hidden="true" />
                  </span>
                  <span className="gd-queue-row-text">
                    <strong>Confirmed — ready to pack</strong>
                    <small>Pack bottles, bundles &amp; free testers</small>
                  </span>
                </span>
                <span
                  className="gd-queue-badge"
                  data-tone={
                    actionQueue.confirmedOrdersCount > 0 ? "ochre" : "teal"
                  }
                >
                  {actionQueue.confirmedOrdersCount}
                </span>
              </Link>

              <Link
                className="gd-queue-row"
                data-attention={actionQueue.packedOrdersCount > 0}
                href="/admin/orders?status=PACKED"
              >
                <span className="gd-queue-row-main">
                  <span className="gd-list-icon">
                    <Truck aria-hidden="true" />
                  </span>
                  <span className="gd-queue-row-text">
                    <strong>Packed — ready to dispatch</strong>
                    <small>Assign batches &amp; hand off to Pathao</small>
                  </span>
                </span>
                <span
                  className="gd-queue-badge"
                  data-tone={
                    actionQueue.packedOrdersCount > 0 ? "ochre" : "teal"
                  }
                >
                  {actionQueue.packedOrdersCount}
                </span>
              </Link>

              <Link
                className="gd-queue-row"
                href="/admin/orders?status=SENT_TO_PATHAO"
              >
                <span className="gd-queue-row-main">
                  <span className="gd-list-icon">
                    <Truck aria-hidden="true" />
                  </span>
                  <span className="gd-queue-row-text">
                    <strong>In transit (Sent to Pathao)</strong>
                    <small>Track delivery completion &amp; COD remittance</small>
                  </span>
                </span>
                <span className="gd-queue-badge">
                  {actionQueue.inTransitOrdersCount}
                </span>
              </Link>

              <Link
                className="gd-queue-row"
                data-attention={actionQueue.lowStockCount > 0}
                href="/admin/stock?lowStockOnly=true"
              >
                <span className="gd-queue-row-main">
                  <span className="gd-list-icon">
                    <TriangleAlert aria-hidden="true" />
                  </span>
                  <span className="gd-queue-row-text">
                    <strong>Low-stock sizes</strong>
                    <small>
                      Active products &amp; variants at or below threshold
                    </small>
                  </span>
                </span>
                <span
                  className="gd-queue-badge"
                  data-tone={actionQueue.lowStockCount > 0 ? "coral" : "teal"}
                >
                  {actionQueue.lowStockCount}
                </span>
              </Link>

              {actionQueue.lowStockPreview.length > 0 ? (
                <div
                  aria-label="Lowest stock items"
                  className="gd-lowstock-chips"
                >
                  {actionQueue.lowStockPreview.map((item) => (
                    <Link
                      className="gd-lowstock-chip"
                      href="/admin/stock?lowStockOnly=true"
                      key={item.variantId}
                    >
                      {item.productName} ({item.sizeLabel}):{" "}
                      {item.availableStock}/{item.lowStockThreshold}
                    </Link>
                  ))}
                </div>
              ) : null}

              <Link className="gd-queue-row" href="/admin/reviews">
                <span className="gd-queue-row-main">
                  <span className="gd-list-icon">
                    <MessageSquareQuote aria-hidden="true" />
                  </span>
                  <span className="gd-queue-row-text">
                    <strong>Unpublished / hidden reviews</strong>
                    <small>Review and publish customer testimonials</small>
                  </span>
                </span>
                <span className="gd-queue-badge">
                  {actionQueue.hiddenReviewsCount}
                </span>
              </Link>

              {actionQueue.demoReviewsCount > 0 ? (
                <Link
                  className="gd-queue-row"
                  data-attention="true"
                  href="/admin/reviews"
                >
                  <span className="gd-queue-row-main">
                    <span className="gd-list-icon">
                      <Sparkles aria-hidden="true" />
                    </span>
                    <span className="gd-queue-row-text">
                      <strong>Demo reviews still active</strong>
                      <small>Delete seeded demo testimonials before launch</small>
                    </span>
                  </span>
                  <span className="gd-queue-badge" data-tone="ochre">
                    {actionQueue.demoReviewsCount}
                  </span>
                </Link>
              ) : null}
            </div>
          </Panel>

          <Panel
            action={
              <Link className="gd-row-btn" href="/admin/expenses">
                Expenses <ArrowRight aria-hidden="true" className="size-3" />
              </Link>
            }
            subtitle="All-time business cash held vs. personal out-of-pocket spend"
            title="Partner cash summary"
          >
            {partners.length === 0 ? (
              <p className="gd-empty" role="status">
                No active partner accounts found.
              </p>
            ) : (
              <div className="gd-partner-list">
                {partners.map((partner) => (
                  <div className="gd-partner-row" key={partner.partnerId}>
                    <div className="gd-partner-head">
                      <strong className="flex items-center gap-1.5">
                        <Wallet aria-hidden="true" className="size-3.5" />
                        {partner.partnerName}
                      </strong>
                    </div>
                    <div className="gd-partner-stats">
                      <div className="gd-partner-stat">
                        <span>Business cash held</span>
                        <strong>
                          {formatTaka(partner.netBusinessCashHeldBdt)}
                        </strong>
                      </div>
                      <div className="gd-partner-stat">
                        <span>Personal out-of-pocket</span>
                        <strong>
                          {formatTaka(partner.partnerPersonalExpensesBdt)}
                        </strong>
                      </div>
                    </div>
                    <div className="gd-partner-sub">
                      Collected {formatTaka(partner.verifiedCollectedBdt)} ·
                      Refunds {formatTaka(partner.refundedOutBdt)} · Cash exp.{" "}
                      {formatTaka(partner.businessCashExpensesBdt)}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Panel>
        </div>
      </div>
    </>
  );
}
