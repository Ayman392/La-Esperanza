"use client";

import { useGSAP } from "@gsap/react";
import { gsap } from "gsap";
import {
  ArrowRight,
  ArrowUpRight,
  Clock3,
  Filter,
  Search,
  ShieldCheck,
  ShoppingBag,
  TriangleAlert,
  Truck,
} from "lucide-react";
import Link from "next/link";
import { type CSSProperties, type ReactNode, useRef, useState } from "react";
import AdminMetricCard, { MetricCounter } from "./admin-metric-card";
import AdminPageHeader from "./admin-page-header";
import {
  type CountFormat,
  DASHBOARD_PERIODS,
  type DashboardPeriod,
  formatMetricCount,
  formatTaka,
  type RecentOrderStatus,
  SAMPLE_DAILY_SALES,
  SAMPLE_ORDER_STATUS_OPTIONS,
  SAMPLE_PERIOD_STATS,
  SAMPLE_RECENT_ORDERS,
} from "./admin-sample-data";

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

interface StackPoint {
  label: string;
  lower: number;
  upper: number;
}

function DailySalesChart({
  items,
  labels,
  tones,
}: {
  items: readonly StackPoint[];
  labels: readonly [string, string];
  tones: readonly [ChartTone, ChartTone];
}) {
  const [active, setActive] = useState<number | null>(null);
  const max =
    Math.max(1, ...items.map((item) => item.lower + item.upper)) * 1.11;
  const selected = active === null ? undefined : items[active];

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
            {selected.label} · {formatTaka(selected.lower + selected.upper)}
          </span>
        ) : null}
      </div>
      <div
        className="gd-stack-plot"
        onMouseLeave={() => setActive(null)}
        style={{ "--gd-series-count": items.length } as CSSProperties}
      >
        {items.map((item, index) => (
          <button
            aria-label={`${item.label}: ${formatTaka(item.lower)} ${labels[0]}, ${formatTaka(item.upper)} ${labels[1]}`}
            aria-pressed={active === index}
            className="gd-stack-column"
            key={item.label}
            onBlur={() => setActive(null)}
            onClick={() => setActive(index)}
            onFocus={() => setActive(index)}
            onMouseEnter={() => setActive(index)}
            type="button"
          >
            <span aria-hidden="true" className="gd-stack-track">
              <span
                className="gd-stack-bar"
                style={{
                  height: `${((item.lower + item.upper) / max) * 100}%`,
                }}
              >
                <i data-tone={tones[1]} style={{ flexGrow: item.upper }} />
                <i data-tone={tones[0]} style={{ flexGrow: item.lower }} />
              </span>
            </span>
            <span aria-hidden="true" className="gd-stack-label">
              {item.label}
            </span>
          </button>
        ))}
      </div>
    </figure>
  );
}

function OrderStatusBadge({ status }: { status: RecentOrderStatus }) {
  const state =
    status === "Paid"
      ? "teal"
      : status === "Needs review" || status === "COD due"
        ? "coral"
        : "ink";

  return (
    <span className="gd-status" data-state={state}>
      <i aria-hidden="true" />
      {status}
    </span>
  );
}

function RecentOrdersPanel() {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<string>("All statuses");

  const filtered = SAMPLE_RECENT_ORDERS.filter((item) => {
    const matchesQuery = `${item.order} ${item.channel} ${item.status}`
      .toLowerCase()
      .includes(query.trim().toLowerCase());
    const matchesStatus = status === "All statuses" || item.status === status;
    return matchesQuery && matchesStatus;
  });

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
              onChange={(event) => setStatus(event.target.value)}
              value={status}
            >
              {SAMPLE_ORDER_STATUS_OPTIONS.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </label>
        </div>
      }
      className="gd-activity"
      title="Recent orders"
    >
      <div className="gd-table-scroll">
        <table>
          <thead>
            <tr>
              <th scope="col">Order</th>
              <th scope="col">Channel</th>
              <th scope="col">Status</th>
              <th scope="col">Amount</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((item) => (
              <tr key={item.id}>
                <td>{item.order}</td>
                <td>{item.channel}</td>
                <td>
                  <OrderStatusBadge status={item.status} />
                </td>
                <td>{formatTaka(item.amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {filtered.length === 0 ? (
        <p className="gd-empty" role="status">
          No matching orders.
        </p>
      ) : null}
    </Panel>
  );
}

interface AdminDashboardViewProps {
  liveLowStockCount: number | null;
}

export default function AdminDashboardView({
  liveLowStockCount,
}: AdminDashboardViewProps) {
  const [period, setPeriod] = useState<DashboardPeriod>("30 days");
  const gridRef = useRef<HTMLDivElement>(null);

  const stats = SAMPLE_PERIOD_STATS[period];
  const codRatio = Math.min(100, Math.round((stats.codDue / stats.codTotal) * 100));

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
          { scaleY: 0, stagger: 0.025, duration: 0.32, clearProps: "transform" },
          0.05,
        );
      }
      if (meters.length > 0) {
        animate.from(
          meters,
          { scaleX: 0, duration: 0.36, clearProps: "transform" },
          0.06,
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
            duration: 0.45,
            onUpdate: () => {
              el.textContent = format(counter.value);
            },
          },
          0.04 + index * 0.015,
        );
      });
    },
    { scope: gridRef, dependencies: [period], revertOnUpdate: true },
  );

  return (
    <>
      <AdminPageHeader
        actions={
          <>
            <span className="gd-sample-pill" role="status">
              <i aria-hidden="true" />
              Sample data
            </span>
            <div
              aria-label="Reporting period"
              className="gd-period"
              role="group"
            >
              {DASHBOARD_PERIODS.map((item) => (
                <button
                  aria-pressed={item === period}
                  key={item}
                  onClick={() => setPeriod(item)}
                  type="button"
                >
                  {item}
                </button>
              ))}
            </div>
          </>
        }
        description="Monthly sales, daily orders, COD due, and payments waiting for verification."
        title="Dashboard"
      />

      <div className="gd-command-grid" ref={gridRef}>
        <Panel
          action={<span className="gd-unit">BDT ৳</span>}
          className="gd-balance"
          title="Monthly sales"
        >
          <div className="gd-balance-number">
            <MetricCounter format="taka" value={stats.monthlySales} />
          </div>
          <div className="gd-balance-change">
            <span className="gd-delta">
              <ArrowUpRight aria-hidden="true" />
              {stats.salesChange}
            </span>
            <span>vs prior period</span>
          </div>
          <div className="gd-balance-actions">
            <Link className="gd-primary" href="/admin/orders">
              View orders <ArrowUpRight aria-hidden="true" />
            </Link>
            <Link className="gd-secondary" href="/admin/stock">
              Check stock <ArrowRight aria-hidden="true" />
            </Link>
          </div>
          <div aria-label="Sales channels" className="gd-streams">
            {stats.channels.map((channel) => (
              <div key={channel.label}>
                <span>{channel.label}</span>
                <strong>{formatTaka(channel.amount)}</strong>
              </div>
            ))}
          </div>
        </Panel>

        <div className="gd-summary">
          <AdminMetricCard
            change={stats.todaysOrdersChange}
            detail="vs yesterday"
            icon={<ShoppingBag />}
            title="Today's orders"
            tone="teal"
            value={stats.todaysOrders}
          />
          <AdminMetricCard
            detail={stats.pendingPaymentsDetail}
            icon={<Clock3 />}
            title="Pending payments"
            value={stats.pendingPayments}
          />
          <AdminMetricCard
            change={stats.pendingDeliveriesChange}
            detail="Pathao & Steadfast"
            icon={<Truck />}
            title="Pending deliveries"
            tone="coral"
            value={stats.pendingDeliveries}
          />
          <Link
            aria-label="View low stock items in Stock"
            className="grid"
            href="/admin/stock?lowStockOnly=true"
          >
            {liveLowStockCount !== null ? (
              <AdminMetricCard
                detail={
                  liveLowStockCount === 0
                    ? "Live · all sizes healthy"
                    : "Live · active sizes at/below limit"
                }
                icon={<TriangleAlert />}
                title="Low stock"
                tone={liveLowStockCount > 0 ? "coral" : undefined}
                value={liveLowStockCount}
              />
            ) : (
              <article className="gd-metric" data-gd-enter>
                <div className="gd-metric-head">
                  <span>Low stock</span>
                  <span aria-hidden="true" className="gd-metric-icon">
                    <TriangleAlert />
                  </span>
                </div>
                <strong className="gd-metric-value">—</strong>
                <div className="gd-metric-caption">
                  <span>Could not load live count</span>
                </div>
              </article>
            )}
          </Link>
        </div>

        <Panel
          className="gd-command-chart"
          subtitle="Paid and pending · last 7 days"
          title="Daily sales"
        >
          <DailySalesChart
            items={SAMPLE_DAILY_SALES.map((day) => ({
              label: day.label,
              lower: day.paid,
              upper: day.pending,
            }))}
            labels={["Paid", "Pending"]}
            tones={["ink", "teal"]}
          />
        </Panel>

        <div className="gd-command-side">
          <Panel className="gd-capacity" title="COD due">
            <div
              aria-label="Cash on delivery due"
              aria-valuemax={stats.codTotal}
              aria-valuemin={0}
              aria-valuenow={stats.codDue}
              className="gd-capacity-track"
              role="meter"
            >
              <span className="gd-fill" style={{ width: `${codRatio}%` }} />
            </div>
            <div className="gd-capacity-label">
              <span>
                <strong>{formatTaka(stats.codDue)}</strong> due
              </span>
              <span>{formatTaka(stats.codTotal)} total COD</span>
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
                <strong>{stats.paymentsToVerify} awaiting check</strong>
                <small>Transaction IDs ready for owner</small>
              </div>
              <Link
                aria-label="Open Orders to verify payments"
                className="gd-icon-button"
                href="/admin/orders"
              >
                <ArrowUpRight aria-hidden="true" />
              </Link>
            </div>
          </Panel>
        </div>

        <RecentOrdersPanel />
      </div>
    </>
  );
}
