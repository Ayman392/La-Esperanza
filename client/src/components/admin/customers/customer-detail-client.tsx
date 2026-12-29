"use client";

import AdminPageHeader from "@/components/admin/admin-page-header";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { AdminCustomerDetail } from "@/lib/admin-customers-types";
import {
  CHANNEL_LABELS,
  DELIVERY_AREA_LABELS,
  ORDER_STATUS_LABELS,
  ORDER_STATUS_TONE,
  PAYMENT_METHOD_LABELS,
  PAYMENT_PURPOSE_LABELS,
  PAYMENT_STATUS_LABELS,
  PAYMENT_STATUS_TONE,
  formatAdminBdt,
  formatDhakaDateTime,
  type AdminDeliveryArea,
} from "@/lib/admin-orders-types";
import { normalizeBangladeshPhone } from "@/lib/bd-districts";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  CircleDollarSign,
  History,
  Loader2,
  Mail,
  Phone,
  Save,
  ShoppingBag,
  User,
  Wallet,
} from "lucide-react";
import Link from "next/link";
import { type FormEvent, useRef, useState } from "react";

interface CustomerDetailClientProps {
  initialCustomer: AdminCustomerDetail;
}

type EditableAreaOption = "" | AdminDeliveryArea;

export default function CustomerDetailClient({
  initialCustomer,
}: CustomerDetailClientProps) {
  const [customer, setCustomer] =
    useState<AdminCustomerDetail>(initialCustomer);

  // Editable profile state
  const [name, setName] = useState(initialCustomer.name);
  const [phone, setPhone] = useState(initialCustomer.phone);
  const [defaultArea, setDefaultArea] = useState<EditableAreaOption>(
    initialCustomer.defaultArea ?? "",
  );
  const [defaultAddress, setDefaultAddress] = useState(
    initialCustomer.defaultAddress ?? "",
  );
  const [notes, setNotes] = useState(initialCustomer.notes ?? "");

  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);

  const savingRef = useRef(false);

  const isDirty =
    name.trim() !== customer.name ||
    phone.trim() !== customer.phone ||
    (defaultArea || null) !== customer.defaultArea ||
    (defaultAddress.trim() || null) !== customer.defaultAddress ||
    (notes.trim() || null) !== customer.notes;

  async function handleSaveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (savingRef.current) return;

    const trimmedName = name.trim();
    if (trimmedName.length < 2) {
      setSaveError("Customer name must be at least 2 characters.");
      setSaveSuccess(null);
      return;
    }

    const normalizedPhone = normalizeBangladeshPhone(phone);
    if (!normalizedPhone) {
      setSaveError(
        "Enter a valid 11-digit Bangladesh mobile number (01XXXXXXXXX).",
      );
      setSaveSuccess(null);
      return;
    }

    const payload: Record<string, string | null> = {};
    if (trimmedName !== customer.name) {
      payload.name = trimmedName;
    }
    if (normalizedPhone !== customer.phone) {
      payload.phone = normalizedPhone;
    }

    const nextArea = defaultArea || null;
    if (nextArea !== customer.defaultArea) {
      payload.defaultArea = nextArea;
    }

    const nextAddress = defaultAddress.trim() || null;
    if (nextAddress !== customer.defaultAddress) {
      payload.defaultAddress = nextAddress;
    }

    const nextNotes = notes.trim() || null;
    if (nextNotes !== customer.notes) {
      payload.notes = nextNotes;
    }

    if (Object.keys(payload).length === 0) {
      setSaveError(null);
      setSaveSuccess("No changes to save.");
      return;
    }

    savingRef.current = true;
    setSaving(true);
    setSaveError(null);
    setSaveSuccess(null);

    try {
      const res = await fetch(
        `/api/admin/customers/${encodeURIComponent(customer.id)}`,
        {
          method: "PATCH",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        },
      );

      const body = (await res.json().catch(() => null)) as
        | { customer: AdminCustomerDetail }
        | { error?: string; code?: string }
        | null;

      if (!res.ok) {
        const message =
          body && "error" in body && body.error
            ? body.error
            : "Could not update customer profile.";
        throw new Error(message);
      }

      if (!body || !("customer" in body)) {
        throw new Error("Unexpected response from the server.");
      }

      const updated = body.customer;
      setCustomer(updated);
      setName(updated.name);
      setPhone(updated.phone);
      setDefaultArea(updated.defaultArea ?? "");
      setDefaultAddress(updated.defaultAddress ?? "");
      setNotes(updated.notes ?? "");
      setSaveSuccess("Customer profile updated.");
    } catch (err) {
      setSaveError(
        err instanceof Error
          ? err.message
          : "Could not save customer changes. Please try again.",
      );
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  const { stats } = customer;

  return (
    <>
      <AdminPageHeader
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link className="gd-secondary" href="/admin/customers">
              <ArrowLeft aria-hidden="true" />
              All customers
            </Link>
            <Link className="gd-primary" href="/admin/orders/new">
              New Order
              <ArrowRight aria-hidden="true" />
            </Link>
          </div>
        }
        description={`Phone: ${customer.phone}${customer.email ? ` · ${customer.email}` : ""} · Customer since ${formatDhakaDateTime(customer.createdAt)}`}
        title={customer.name}
      />

      <div className="gd-form-stack">
        {/* Lifetime KPI Metrics */}
        <section aria-label="Customer lifetime summary" className="gd-metric-grid">
          <div className="gd-metric">
            <div className="gd-metric-head">
              <span>Active orders</span>
              <span className="gd-metric-icon">
                <ShoppingBag aria-hidden="true" />
              </span>
            </div>
            <strong className="gd-metric-value">
              {stats.orderCount.toLocaleString("en-US")}
            </strong>
            <span className="gd-metric-caption">
              {stats.cancelledCount > 0 || stats.returnedCount > 0
                ? `${stats.cancelledCount} cancelled · ${stats.returnedCount} returned`
                : stats.orderCount >= 2
                  ? "Repeat buyer"
                  : `${stats.totalOrdersCount} total`}
            </span>
          </div>

          <div className="gd-metric">
            <div className="gd-metric-head">
              <span>Lifetime spend</span>
              <span
                className="gd-metric-icon"
                style={{ color: "var(--gd-teal)" }}
              >
                <CircleDollarSign aria-hidden="true" />
              </span>
            </div>
            <strong className="gd-metric-value">
              {formatAdminBdt(stats.totalSpentBdt)}
            </strong>
            <span className="gd-metric-caption">
              Excludes cancelled &amp; returned
            </span>
          </div>

          <div className="gd-metric">
            <div className="gd-metric-head">
              <span>Verified paid</span>
              <span
                className="gd-metric-icon"
                style={{ color: "var(--gd-teal)" }}
              >
                <Wallet aria-hidden="true" />
              </span>
            </div>
            <strong className="gd-metric-value">
              {formatAdminBdt(stats.verifiedPaidBdt)}
            </strong>
            <span className="gd-metric-caption">
              {stats.refundedBdt > 0
                ? `Net after ${formatAdminBdt(stats.refundedBdt)} refunded`
                : "Net verified payments"}
            </span>
          </div>

          <div
            className="gd-metric"
            style={
              stats.dueBalanceBdt > 0
                ? { borderColor: "var(--gd-coral)" }
                : undefined
            }
          >
            <div className="gd-metric-head">
              <span>Open customer due</span>
              <span
                className="gd-metric-icon"
                style={
                  stats.dueBalanceBdt > 0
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
                stats.dueBalanceBdt > 0
                  ? { color: "var(--gd-coral)" }
                  : undefined
              }
            >
              {formatAdminBdt(stats.dueBalanceBdt)}
            </strong>
            <span className="gd-metric-caption">
              {stats.openDueCount > 0
                ? `${stats.openDueCount} open ${stats.openDueCount === 1 ? "balance" : "balances"}`
                : "No unsettled dues"}
            </span>
          </div>
        </section>

        <div className="gd-split-layout">
          {/* LEFT MAIN COLUMN: Open Dues, Order History, Audit Log */}
          <div className="gd-split-main">
            {/* Open Customer Dues */}
            {customer.openDues.length > 0 ? (
              <section
                className="gd-panel"
                style={{ borderColor: "var(--gd-coral)" }}
              >
                <div className="gd-panel-head">
                  <div>
                    <h2 style={{ color: "var(--gd-coral)" }}>
                      Open Customer Dues ({customer.openDues.length})
                    </h2>
                    <p>
                      Settle customer balances on the order page so partner
                      custody and audit logs stay accurate.
                    </p>
                  </div>
                </div>

                <div className="gd-table-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Order #</th>
                        <th>Order status</th>
                        <th>Due amount</th>
                        <th>Method / purpose</th>
                        <th>Recorded</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {customer.openDues.map((due) => (
                        <tr key={due.paymentId}>
                          <td className="font-mono font-bold">
                            <Link
                              className="hover:underline"
                              href={`/admin/orders/${due.orderId}`}
                            >
                              {due.orderNumber}
                            </Link>
                          </td>
                          <td>
                            <span
                              className="gd-status"
                              data-state={ORDER_STATUS_TONE[due.orderStatus]}
                            >
                              <i />
                              {ORDER_STATUS_LABELS[due.orderStatus]}
                            </span>
                          </td>
                          <td
                            className="font-bold tabular-nums"
                            style={{ color: "var(--gd-coral)" }}
                          >
                            {formatAdminBdt(due.amountBdt)}
                          </td>
                          <td>
                            {PAYMENT_METHOD_LABELS[due.method]} ·{" "}
                            {PAYMENT_PURPOSE_LABELS[due.purpose]}
                          </td>
                          <td style={{ color: "var(--gd-muted)" }}>
                            {formatDhakaDateTime(due.createdAt)}
                          </td>
                          <td>
                            <Link
                              className="gd-row-btn"
                              href={`/admin/orders/${due.orderId}`}
                            >
                              Settle in Order
                              <ArrowRight aria-hidden="true" className="size-3" />
                            </Link>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            ) : null}

            {/* Order History */}
            <section className="gd-panel">
              <div className="gd-panel-head">
                <div>
                  <h2>Order History</h2>
                  <p>
                    {stats.totalOrdersCount > customer.ordersLimit
                      ? `Showing latest ${customer.ordersLimit} of ${stats.totalOrdersCount.toLocaleString("en-US")} orders`
                      : `${stats.totalOrdersCount.toLocaleString("en-US")} ${stats.totalOrdersCount === 1 ? "order" : "orders"} total`}
                    {stats.lastOrderAt
                      ? ` · Last order ${formatDhakaDateTime(stats.lastOrderAt)}`
                      : ""}
                  </p>
                </div>
              </div>

              {customer.orders.length === 0 ? (
                <p className="gd-empty">
                  No orders are linked to this customer yet.
                </p>
              ) : (
                <div className="gd-table-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Order #</th>
                        <th>Date</th>
                        <th>Channel</th>
                        <th>Area</th>
                        <th>Items</th>
                        <th>Total</th>
                        <th>Payment</th>
                        <th>Status</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {customer.orders.map((order) => (
                        <tr key={order.id}>
                          <td className="font-mono font-bold">
                            <Link
                              className="hover:underline"
                              href={`/admin/orders/${order.id}`}
                            >
                              {order.orderNumber}
                            </Link>
                          </td>
                          <td style={{ color: "var(--gd-muted)" }}>
                            {formatDhakaDateTime(order.createdAt)}
                          </td>
                          <td>{CHANNEL_LABELS[order.channel]}</td>
                          <td>{DELIVERY_AREA_LABELS[order.deliveryArea]}</td>
                          <td className="tabular-nums">{order.itemCount}</td>
                          <td className="font-semibold tabular-nums">
                            {formatAdminBdt(order.totalBdt)}
                          </td>
                          <td>
                            <span
                              className="gd-status"
                              data-state={
                                PAYMENT_STATUS_TONE[order.paymentStatus]
                              }
                            >
                              <i />
                              {PAYMENT_STATUS_LABELS[order.paymentStatus]}
                            </span>
                          </td>
                          <td>
                            <span
                              className="gd-status"
                              data-state={ORDER_STATUS_TONE[order.status]}
                            >
                              <i />
                              {ORDER_STATUS_LABELS[order.status]}
                            </span>
                          </td>
                          <td>
                            <Link
                              className="gd-row-btn"
                              href={`/admin/orders/${order.id}`}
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
              )}
            </section>

            {/* Customer Audit History */}
            <section className="gd-panel">
              <div className="gd-panel-head">
                <div>
                  <h2 className="inline-flex items-center gap-1.5">
                    <History aria-hidden="true" className="size-4" />
                    Profile Audit Log
                  </h2>
                  <p>Recent owner edits to this customer profile.</p>
                </div>
              </div>

              {customer.auditLogs.length === 0 ? (
                <p className="gd-empty">
                  No profile edits have been recorded yet.
                </p>
              ) : (
                <div className="gd-table-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Action</th>
                        <th>By</th>
                        <th>Updated fields</th>
                      </tr>
                    </thead>
                    <tbody>
                      {customer.auditLogs.map((log) => {
                        const changedKeys =
                          log.afterData && typeof log.afterData === "object"
                            ? Object.keys(log.afterData)
                            : [];
                        return (
                          <tr key={log.id}>
                            <td style={{ color: "var(--gd-muted)" }}>
                              {formatDhakaDateTime(log.createdAt)}
                            </td>
                            <td className="font-semibold">{log.action}</td>
                            <td>{log.actorName ?? "—"}</td>
                            <td style={{ color: "var(--gd-muted)" }}>
                              {changedKeys.length > 0
                                ? changedKeys.join(", ")
                                : "—"}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>

          {/* RIGHT RAIL: Contact & Edit Form */}
          <div className="gd-split-rail">
            <section className="gd-panel">
              <div className="gd-panel-head">
                <div>
                  <h2 className="inline-flex items-center gap-1.5">
                    <User aria-hidden="true" className="size-4" />
                    Customer Profile
                  </h2>
                  <p>
                    Phone changes apply to this profile only; historical order
                    snapshots remain unchanged.
                  </p>
                </div>
              </div>

              {customer.email ? (
                <div
                  className="mb-4 flex items-center gap-2 rounded-xl border px-3 py-2 text-xs"
                  style={{
                    borderColor: "var(--gd-line)",
                    background: "var(--gd-inner)",
                  }}
                >
                  <Mail
                    aria-hidden="true"
                    className="size-3.5 shrink-0"
                    style={{ color: "var(--gd-muted)" }}
                  />
                  <span className="truncate" title={customer.email}>
                    Linked account: <strong>{customer.email}</strong>
                  </span>
                </div>
              ) : null}

              <form className="gd-form-stack" onSubmit={handleSaveProfile}>
                {saveError ? (
                  <div className="gd-alert-error" role="alert">
                    {saveError}
                  </div>
                ) : null}

                {saveSuccess ? (
                  <div
                    className="flex items-center gap-2 rounded-xl border p-3 text-xs font-semibold"
                    role="status"
                    style={{
                      borderColor: "var(--gd-teal)",
                      color: "var(--gd-teal)",
                      background:
                        "color-mix(in srgb, var(--gd-teal) 10%, transparent)",
                    }}
                  >
                    <CheckCircle2
                      aria-hidden="true"
                      className="size-4 shrink-0"
                    />
                    <span>{saveSuccess}</span>
                  </div>
                ) : null}

                <div className="gd-field">
                  <Label htmlFor="cust-name">Full name *</Label>
                  <Input
                    className="gd-input"
                    disabled={saving}
                    id="cust-name"
                    maxLength={120}
                    onChange={(e) => {
                      setName(e.target.value);
                      setSaveError(null);
                      setSaveSuccess(null);
                    }}
                    required
                    value={name}
                  />
                </div>

                <div className="gd-field">
                  <Label htmlFor="cust-phone">Bangladesh phone *</Label>
                  <div className="relative">
                    <Phone
                      aria-hidden="true"
                      className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2"
                      style={{ color: "var(--gd-muted)" }}
                    />
                    <Input
                      className="gd-input pl-8 font-mono"
                      disabled={saving}
                      id="cust-phone"
                      inputMode="tel"
                      onChange={(e) => {
                        setPhone(e.target.value);
                        setSaveError(null);
                        setSaveSuccess(null);
                      }}
                      placeholder="01712345678"
                      required
                      type="tel"
                      value={phone}
                    />
                  </div>
                </div>

                <div className="gd-field">
                  <Label htmlFor="cust-area">Default delivery area</Label>
                  <select
                    className="gd-filter w-full"
                    disabled={saving}
                    id="cust-area"
                    onChange={(e) => {
                      setDefaultArea(e.target.value as EditableAreaOption);
                      setSaveError(null);
                      setSaveSuccess(null);
                    }}
                    style={{ minBlockSize: "40px", paddingInline: "10px" }}
                    value={defaultArea}
                  >
                    <option value="">Not set (—)</option>
                    <option value="INSIDE_DHAKA">Inside Dhaka</option>
                    <option value="OUTSIDE_DHAKA">Outside Dhaka</option>
                    <option value="IN_PERSON">In-Person</option>
                  </select>
                </div>

                <div className="gd-field">
                  <Label htmlFor="cust-address">Default address</Label>
                  <Textarea
                    className="gd-textarea"
                    disabled={saving}
                    id="cust-address"
                    maxLength={300}
                    onChange={(e) => {
                      setDefaultAddress(e.target.value);
                      setSaveError(null);
                      setSaveSuccess(null);
                    }}
                    placeholder="House, road, area, district…"
                    rows={3}
                    value={defaultAddress}
                  />
                </div>

                <div className="gd-field">
                  <Label htmlFor="cust-notes">Internal owner notes</Label>
                  <Textarea
                    className="gd-textarea"
                    disabled={saving}
                    id="cust-notes"
                    maxLength={1000}
                    onChange={(e) => {
                      setNotes(e.target.value);
                      setSaveError(null);
                      setSaveSuccess(null);
                    }}
                    placeholder="Scent preferences, delivery remarks, VIP notes…"
                    rows={4}
                    value={notes}
                  />
                </div>

                <div
                  className="flex flex-col gap-1 border-t pt-3 text-[11px]"
                  style={{
                    borderColor: "var(--gd-line)",
                    color: "var(--gd-muted)",
                  }}
                >
                  <span>
                    Default area:{" "}
                    <strong style={{ color: "var(--gd-ink)" }}>
                      {customer.defaultArea
                        ? DELIVERY_AREA_LABELS[customer.defaultArea]
                        : "—"}
                    </strong>
                  </span>
                  <span>
                    Last updated:{" "}
                    <strong style={{ color: "var(--gd-ink)" }}>
                      {formatDhakaDateTime(customer.updatedAt)}
                    </strong>
                  </span>
                </div>

                <button
                  className="gd-primary w-full"
                  disabled={saving || !isDirty}
                  type="submit"
                >
                  {saving ? (
                    <Loader2 aria-hidden="true" className="animate-spin" />
                  ) : (
                    <Save aria-hidden="true" />
                  )}
                  {saving ? "Saving…" : "Save changes"}
                </button>
              </form>
            </section>
          </div>
        </div>
      </div>
    </>
  );
}
