"use client";

import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  CircleDollarSign,
  ClipboardList,
  Loader2,
  PackageCheck,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldAlert,
  Truck,
  X,
  XCircle,
} from "lucide-react";
import Link from "next/link";
import {
  type FormEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import AdminPageHeader from "@/components/admin/admin-page-header";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  CHANNEL_LABELS,
  DELIVERY_AREA_LABELS,
  formatAdminBdt,
  formatDhakaDateTime,
  ORDER_STATUS_LABELS,
  ORDER_STATUS_TONE,
  PAYMENT_METHOD_LABELS,
  PAYMENT_PURPOSE_LABELS,
  PAYMENT_RECORD_STATUS_LABELS,
  PAYMENT_RECORD_STATUS_TONE,
  PAYMENT_STATUS_LABELS,
  PAYMENT_STATUS_TONE,
  type AdminOrderDetail,
  type AdminOrderDetailPayment,
  type AdminOrderStatus,
  type AdminPaymentMethod,
  type AdminPaymentPurpose,
  type AdminPaymentRecordStatus,
} from "@/lib/admin-orders-types";
import { triggerPublicProductsRevalidate } from "@/lib/revalidate-public-products";

interface OrderDetailClientProps {
  initialOrder: AdminOrderDetail;
}

function AdminOrderDialog({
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

type ActiveModal =
  | null
  | { kind: "verify"; payment: AdminOrderDetailPayment; decision: "VERIFY" | "REJECT" }
  | { kind: "settle"; payment: AdminOrderDetailPayment }
  | { kind: "record-payment" }
  | { kind: "confirm-override" }
  | { kind: "dispatch" }
  | { kind: "cancel" }
  | { kind: "return" };

interface InspectionDraft {
  resellable: number;
  damaged: number;
  reason: string;
}

function safeRevalidatePublicProducts() {
  void triggerPublicProductsRevalidate().catch(() => {
    // Best-effort only; never surface errors on completed order mutations.
  });
}

export default function OrderDetailClient({
  initialOrder,
}: OrderDetailClientProps) {
  const [order, setOrder] = useState<AdminOrderDetail>(initialOrder);
  const [refreshing, setRefreshing] = useState(false);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [bannerSuccess, setBannerSuccess] = useState<string | null>(null);
  const [activeModal, setActiveModal] = useState<ActiveModal>(null);

  // Shared synchronous double-submit lock for direct status transitions & notes
  const actionLockRef = useRef(false);
  const [actionPending, setActionPending] = useState(false);

  // Editable internal notes / courier / tracking state
  const [adminNoteDraft, setAdminNoteDraft] = useState(order.adminNote ?? "");
  const [courierDraft, setCourierDraft] = useState(order.courierName ?? "");
  const [trackingDraft, setTrackingDraft] = useState(
    order.trackingNumber ?? "",
  );
  const [notesSaving, setNotesSaving] = useState(false);
  const notesLockRef = useRef(false);

  // Return inspection drafts keyed by orderItemBatchId
  const [inspectionDrafts, setInspectionDrafts] = useState<
    Record<string, InspectionDraft>
  >({});
  const [inspectSaving, setInspectSaving] = useState(false);
  const inspectLockRef = useRef(false);

  const syncEditableFields = useCallback((nextOrder: AdminOrderDetail) => {
    setOrder(nextOrder);
    setAdminNoteDraft(nextOrder.adminNote ?? "");
    setCourierDraft(nextOrder.courierName ?? "");
    setTrackingDraft(nextOrder.trackingNumber ?? "");
  }, []);

  const refreshOrder = useCallback(async () => {
    setRefreshing(true);
    setBannerError(null);
    try {
      const res = await fetch(
        `/api/admin/orders/${encodeURIComponent(order.id)}`,
        {
          method: "GET",
          credentials: "same-origin",
          cache: "no-store",
        },
      );
      if (!res.ok) {
        throw new Error("Could not refresh order.");
      }
      const payload = (await res.json()) as { order: AdminOrderDetail };
      syncEditableFields(payload.order);
    } catch (err) {
      setBannerError(
        err instanceof Error ? err.message : "Could not refresh order.",
      );
    } finally {
      setRefreshing(false);
    }
  }, [order.id, syncEditableFields]);

  const uninspectedBatches = useMemo(() => {
    const list: Array<{
      orderItemBatchId: string;
      productName: string;
      sizeLabel: string;
      batchNumber: string;
      quantity: number;
      restockedQty: number;
      writtenOffQty: number;
      uninspectedQty: number;
    }> = [];

    for (const item of order.items) {
      for (const batch of item.batches) {
        if (batch.uninspectedQty > 0) {
          list.push({
            orderItemBatchId: batch.id,
            productName: item.productName,
            sizeLabel: item.sizeLabel,
            batchNumber: batch.batchNumber,
            quantity: batch.quantity,
            restockedQty: batch.restockedQty,
            writtenOffQty: batch.writtenOffQty,
            uninspectedQty: batch.uninspectedQty,
          });
        }
      }
    }
    return list;
  }, [order.items]);

  // Gross margin safeguard: never treat null unitCostBdt as ৳0
  const marginInfo = useMemo(() => {
    if (order.items.length === 0) {
      return { complete: false as const, label: "No items" };
    }
    const missingCost = order.items.some((item) => item.unitCostBdt === null);
    if (missingCost) {
      const isPreDispatch =
        order.status === "NEW" ||
        order.status === "CONFIRMED" ||
        order.status === "PACKED";
      return {
        complete: false as const,
        label: isPreDispatch ? "Assigned at dispatch" : "Cost incomplete",
      };
    }

    const totalCostBdt = order.items.reduce(
      (sum, item) => sum + (item.unitCostBdt ?? 0) * item.quantity,
      0,
    );
    const netProductRevenueBdt = order.itemsSubtotalBdt - order.discountBdt;
    return {
      complete: true as const,
      totalCostBdt,
      grossMarginBdt: netProductRevenueBdt - totalCostBdt,
    };
  }, [order.discountBdt, order.items, order.itemsSubtotalBdt, order.status]);

  const advanceGateBlocked =
    order.advanceRequiredBdt > 0 &&
    order.paymentSummary.paidBdt < order.advanceRequiredBdt;

  const bundlesById = useMemo(
    () => new Map(order.bundles.map((b) => [b.id, b])),
    [order.bundles],
  );

  const runDirectStatusTransition = async (targetStatus: AdminOrderStatus) => {
    if (actionLockRef.current) return;
    actionLockRef.current = true;
    setActionPending(true);
    setBannerError(null);
    setBannerSuccess(null);

    try {
      const res = await fetch(
        `/api/admin/orders/${encodeURIComponent(order.id)}/status`,
        {
          method: "PATCH",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: targetStatus }),
        },
      );
      const body = (await res.json().catch(() => null)) as {
        order?: AdminOrderDetail;
        stockAvailabilityChanged?: boolean;
        error?: string;
      } | null;

      if (!res.ok || !body?.order) {
        throw new Error(
          body?.error ??
            `Could not move order to ${ORDER_STATUS_LABELS[targetStatus]}.`,
        );
      }

      syncEditableFields(body.order);
      setBannerSuccess(
        `Order moved to ${ORDER_STATUS_LABELS[body.order.status]}.`,
      );
      if (body.stockAvailabilityChanged) {
        safeRevalidatePublicProducts();
      }
    } catch (err) {
      setBannerError(
        err instanceof Error ? err.message : "Could not update order status.",
      );
    } finally {
      actionLockRef.current = false;
      setActionPending(false);
    }
  };

  const handleSaveNotes = async (event: FormEvent) => {
    event.preventDefault();
    if (notesLockRef.current) return;
    notesLockRef.current = true;
    setNotesSaving(true);
    setBannerError(null);
    setBannerSuccess(null);

    try {
      const res = await fetch(
        `/api/admin/orders/${encodeURIComponent(order.id)}/notes`,
        {
          method: "PATCH",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            adminNote: adminNoteDraft.trim() || null,
            courierName: courierDraft.trim() || null,
            trackingNumber: trackingDraft.trim() || null,
          }),
        },
      );
      const body = (await res.json().catch(() => null)) as {
        order?: AdminOrderDetail;
        error?: string;
      } | null;

      if (!res.ok || !body?.order) {
        throw new Error(body?.error ?? "Could not save order notes.");
      }

      syncEditableFields(body.order);
      setBannerSuccess("Notes and courier details saved.");
    } catch (err) {
      setBannerError(
        err instanceof Error ? err.message : "Could not save notes.",
      );
    } finally {
      notesLockRef.current = false;
      setNotesSaving(false);
    }
  };

  const handleReturnInspectionSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (inspectLockRef.current) return;

    const inspections: Array<{
      orderItemBatchId: string;
      disposition: "RESELLABLE" | "DAMAGED";
      quantity: number;
      reason?: string;
    }> = [];

    for (const batch of uninspectedBatches) {
      const draft = inspectionDrafts[batch.orderItemBatchId] ?? {
        resellable: 0,
        damaged: 0,
        reason: "",
      };
      const resellable = Math.max(0, Math.trunc(draft.resellable));
      const damaged = Math.max(0, Math.trunc(draft.damaged));

      if (resellable + damaged > batch.uninspectedQty) {
        setBannerError(
          `Resellable + damaged cannot exceed ${batch.uninspectedQty} uninspected unit(s) for ${batch.productName} (${batch.batchNumber}).`,
        );
        return;
      }

      if (resellable > 0) {
        inspections.push({
          orderItemBatchId: batch.orderItemBatchId,
          disposition: "RESELLABLE",
          quantity: resellable,
        });
      }

      if (damaged > 0) {
        const trimmedReason = draft.reason.trim();
        if (trimmedReason.length < 3) {
          setBannerError(
            `Enter a short damage reason for ${batch.productName} (${batch.batchNumber}).`,
          );
          return;
        }
        inspections.push({
          orderItemBatchId: batch.orderItemBatchId,
          disposition: "DAMAGED",
          quantity: damaged,
          reason: trimmedReason,
        });
      }
    }

    if (inspections.length === 0) {
      setBannerError(
        "Enter at least one resellable or damaged quantity before saving inspection.",
      );
      return;
    }

    inspectLockRef.current = true;
    setInspectSaving(true);
    setBannerError(null);
    setBannerSuccess(null);

    try {
      const res = await fetch(
        `/api/admin/orders/${encodeURIComponent(order.id)}/return-inspect`,
        {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ inspections }),
        },
      );
      const body = (await res.json().catch(() => null)) as {
        order?: AdminOrderDetail;
        stockAvailabilityChanged?: boolean;
        error?: string;
      } | null;

      if (!res.ok || !body?.order) {
        throw new Error(body?.error ?? "Could not save return inspection.");
      }

      syncEditableFields(body.order);
      setInspectionDrafts({});
      setBannerSuccess("Return inspection recorded and stock updated.");
      if (body.stockAvailabilityChanged) {
        safeRevalidatePublicProducts();
      }
    } catch (err) {
      setBannerError(
        err instanceof Error
          ? err.message
          : "Could not save return inspection.",
      );
    } finally {
      inspectLockRef.current = false;
      setInspectSaving(false);
    }
  };

  return (
    <>
      <AdminPageHeader
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link className="gd-secondary" href="/admin/orders">
              <ArrowLeft aria-hidden="true" />
              Back to Orders
            </Link>
            <Button
              className="gd-secondary"
              disabled={refreshing}
              onClick={() => void refreshOrder()}
              type="button"
              variant="outline"
            >
              <RefreshCw
                aria-hidden="true"
                className={refreshing ? "animate-spin" : undefined}
              />
              Refresh
            </Button>
          </div>
        }
        description={`${CHANNEL_LABELS[order.channel]} · ${DELIVERY_AREA_LABELS[order.deliveryArea]} · Created ${formatDhakaDateTime(order.timestamps.createdAt)}`}
        title={order.orderNumber}
      />

      <div className="gd-form-stack">
        {/* Status strip */}
        <div className="flex flex-wrap items-center gap-2">
          <span
            className="gd-status"
            data-state={ORDER_STATUS_TONE[order.status]}
          >
            <i aria-hidden="true" />
            {ORDER_STATUS_LABELS[order.status]}
          </span>
          <span
            className="gd-status"
            data-state={PAYMENT_STATUS_TONE[order.paymentSummary.overallStatus]}
          >
            <i aria-hidden="true" />
            {PAYMENT_STATUS_LABELS[order.paymentSummary.overallStatus]}
          </span>
          {order.trackingNumber ? (
            <span
              className="rounded-full border px-3 py-1 font-mono text-xs"
              style={{
                borderColor: "var(--gd-line)",
                background: "var(--gd-inner)",
              }}
            >
              {order.courierName ?? "Pathao"}: {order.trackingNumber}
            </span>
          ) : null}
        </div>

        {bannerError ? (
          <div
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3.5 text-xs"
            role="alert"
            style={{
              borderColor: "var(--gd-coral)",
              color: "var(--gd-coral)",
              background: "color-mix(in srgb, var(--gd-coral) 10%, transparent)",
            }}
          >
            <span className="inline-flex items-center gap-2 font-semibold">
              <AlertTriangle aria-hidden="true" className="size-4 shrink-0" />
              {bannerError}
            </span>
            <button
              className="gd-secondary"
              onClick={() => void refreshOrder()}
              type="button"
            >
              Refresh order
            </button>
          </div>
        ) : null}

        {bannerSuccess ? (
          <div
            className="flex items-center gap-2 rounded-xl border p-3.5 text-xs font-semibold"
            role="status"
            style={{
              borderColor: "var(--gd-teal)",
              color: "var(--gd-teal)",
              background: "color-mix(in srgb, var(--gd-teal) 10%, transparent)",
            }}
          >
            <CheckCircle2 aria-hidden="true" className="size-4 shrink-0" />
            <span>{bannerSuccess}</span>
          </div>
        ) : null}

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          {/* LEFT COLUMN (2/3): Items, Payments, Return Inspection, History */}
          <div className="flex flex-col gap-4 lg:col-span-2">
            {/* Items & Pricing Panel */}
            <section className="gd-panel">
              <div className="gd-panel-head">
                <div>
                  <h2>Items &amp; Pricing</h2>
                  <p>
                    {order.items.length}{" "}
                    {order.items.length === 1 ? "line item" : "line items"}
                    {order.bundles.length > 0
                      ? ` · ${order.bundles.length} ${order.bundles.length === 1 ? "bundle" : "bundles"}`
                      : ""}
                  </p>
                </div>
              </div>

              <div className="gd-table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Perfume &amp; Size</th>
                      <th>Qty</th>
                      <th>Unit</th>
                      <th>Line Total</th>
                      <th>Cost / Batches</th>
                    </tr>
                  </thead>
                  <tbody>
                    {order.items.map((item) => {
                      const bundle = item.orderBundleId
                        ? bundlesById.get(item.orderBundleId)
                        : null;
                      return (
                        <tr key={item.id}>
                          <td>
                            <div className="font-semibold">
                              {item.productName} · {item.sizeLabel}
                            </div>
                            <div
                              className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px]"
                              style={{ color: "var(--gd-muted)" }}
                            >
                              <span className="font-mono">{item.sku}</span>
                              {bundle ? (
                                <span
                                  className="rounded-full border px-2 py-0.5 text-[10px] font-semibold"
                                  style={{ borderColor: "var(--gd-line)" }}
                                >
                                  {bundle.bundleTitle} (
                                  {formatAdminBdt(bundle.bundlePriceBdt)})
                                </span>
                              ) : null}
                              {item.itemType === "FREE_TESTER" ? (
                                <span
                                  className="rounded-full border px-2 py-0.5 text-[10px] font-semibold"
                                  style={{
                                    borderColor: "var(--gd-teal)",
                                    color: "var(--gd-teal)",
                                  }}
                                >
                                  Free tester
                                </span>
                              ) : null}
                            </div>
                          </td>
                          <td className="tabular-nums font-semibold">
                            {item.quantity}
                          </td>
                          <td className="tabular-nums">
                            {item.itemType === "STANDARD"
                              ? formatAdminBdt(item.unitPriceBdt)
                              : "—"}
                          </td>
                          <td className="tabular-nums font-semibold">
                            {item.itemType === "STANDARD"
                              ? formatAdminBdt(item.lineTotalBdt)
                              : item.itemType === "FREE_TESTER"
                                ? "Free"
                                : "In bundle"}
                          </td>
                          <td>
                            <div
                              className="text-[11px]"
                              style={{ color: "var(--gd-muted)" }}
                            >
                              Cost:{" "}
                              {item.unitCostBdt !== null
                                ? `${formatAdminBdt(item.unitCostBdt)} / unit`
                                : order.status === "NEW" ||
                                    order.status === "CONFIRMED" ||
                                    order.status === "PACKED"
                                  ? "Assigned at dispatch"
                                  : "Not set"}
                            </div>
                            {item.batches.length > 0 ? (
                              <div className="mt-1 flex flex-wrap gap-1">
                                {item.batches.map((b) => (
                                  <span
                                    className="rounded border px-1.5 py-0.5 font-mono text-[10px]"
                                    key={b.id}
                                    style={{
                                      borderColor: "var(--gd-line)",
                                      background: "var(--gd-inner)",
                                    }}
                                  >
                                    {b.batchNumber} × {b.quantity}
                                    {b.restockedQty > 0
                                      ? ` (+${b.restockedQty} restocked)`
                                      : ""}
                                    {b.writtenOffQty > 0
                                      ? ` (-${b.writtenOffQty} damaged)`
                                      : ""}
                                  </span>
                                ))}
                              </div>
                            ) : item.suggestedBatches.length > 0 ? (
                              <div
                                className="mt-1 text-[10px]"
                                style={{ color: "var(--gd-muted)" }}
                              >
                                FIFO next:{" "}
                                {item.suggestedBatches
                                  .slice(0, 2)
                                  .map(
                                    (sb) =>
                                      `${sb.batchNumber} (${sb.remainingQty})`,
                                  )
                                  .join(", ")}
                              </div>
                            ) : null}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Totals & Margin breakdown */}
              <div
                className="mt-4 grid grid-cols-1 gap-2 border-t pt-4 text-xs sm:grid-cols-2"
                style={{ borderColor: "var(--gd-line)" }}
              >
                <div className="flex flex-col gap-1.5">
                  <div className="flex justify-between">
                    <span style={{ color: "var(--gd-muted)" }}>
                      Items subtotal
                    </span>
                    <span className="font-semibold tabular-nums">
                      {formatAdminBdt(order.itemsSubtotalBdt)}
                    </span>
                  </div>
                  {order.discountBdt > 0 ? (
                    <div className="flex justify-between">
                      <span style={{ color: "var(--gd-muted)" }}>Discount</span>
                      <span
                        className="font-semibold tabular-nums"
                        style={{ color: "var(--gd-teal)" }}
                      >
                        -{formatAdminBdt(order.discountBdt)}
                      </span>
                    </div>
                  ) : null}
                  <div className="flex justify-between">
                    <span style={{ color: "var(--gd-muted)" }}>
                      Delivery ({DELIVERY_AREA_LABELS[order.deliveryArea]})
                    </span>
                    <span className="font-semibold tabular-nums">
                      {formatAdminBdt(order.deliveryChargeBdt)}
                    </span>
                  </div>
                  <div
                    className="flex justify-between border-t pt-2 text-sm font-bold"
                    style={{ borderColor: "var(--gd-line)" }}
                  >
                    <span>Order Total</span>
                    <span className="tabular-nums">
                      {formatAdminBdt(order.totalBdt)}
                    </span>
                  </div>
                </div>

                <div
                  className="flex flex-col gap-1.5 rounded-xl border p-3"
                  style={{
                    borderColor: "var(--gd-line)",
                    background: "var(--gd-inner)",
                  }}
                >
                  <div className="flex justify-between">
                    <span style={{ color: "var(--gd-muted)" }}>
                      Advance required
                    </span>
                    <span className="font-semibold tabular-nums">
                      {formatAdminBdt(order.advanceRequiredBdt)}
                    </span>
                  </div>
                  {marginInfo.complete ? (
                    <>
                      <div className="flex justify-between">
                        <span style={{ color: "var(--gd-muted)" }}>
                          Total item cost
                        </span>
                        <span className="font-semibold tabular-nums">
                          {formatAdminBdt(marginInfo.totalCostBdt)}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span style={{ color: "var(--gd-muted)" }}>
                          Gross margin (excl. delivery)
                        </span>
                        <span
                          className="font-bold tabular-nums"
                          style={{
                            color:
                              marginInfo.grossMarginBdt >= 0
                                ? "var(--gd-teal)"
                                : "var(--gd-coral)",
                          }}
                        >
                          {formatAdminBdt(marginInfo.grossMarginBdt)}
                        </span>
                      </div>
                    </>
                  ) : (
                    <div className="flex justify-between">
                      <span style={{ color: "var(--gd-muted)" }}>
                        Gross margin
                      </span>
                      <span
                        className="font-medium"
                        style={{ color: "var(--gd-muted)" }}
                      >
                        {marginInfo.label}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            </section>

            {/* Payment Ledger Panel */}
            <section className="gd-panel">
              <div className="gd-panel-head">
                <div>
                  <h2>Payment Ledger</h2>
                  <p>
                    Verified {formatAdminBdt(order.paymentSummary.paidBdt)} ·
                    Remaining {formatAdminBdt(order.paymentSummary.remainingBdt)}
                    {order.paymentSummary.pendingVerificationBdt > 0
                      ? ` · Pending ${formatAdminBdt(order.paymentSummary.pendingVerificationBdt)}`
                      : ""}
                  </p>
                </div>
                <button
                  className="gd-primary"
                  onClick={() => setActiveModal({ kind: "record-payment" })}
                  type="button"
                >
                  <Plus aria-hidden="true" />
                  Record payment
                </button>
              </div>

              {order.payments.length === 0 ? (
                <p className="text-xs" style={{ color: "var(--gd-muted)" }}>
                  No payments recorded yet (Cash on Delivery will be recorded as
                  Due from Courier upon delivery, or record a payment manually).
                </p>
              ) : (
                <div className="gd-table-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Method &amp; Purpose</th>
                        <th>Amount</th>
                        <th>Reference</th>
                        <th>Holder / Verified</th>
                        <th>Status</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {order.payments.map((payment) => (
                        <tr key={payment.id}>
                          <td>
                            <div className="font-semibold">
                              {PAYMENT_METHOD_LABELS[payment.method]}
                            </div>
                            <div
                              className="text-[11px]"
                              style={{ color: "var(--gd-muted)" }}
                            >
                              {PAYMENT_PURPOSE_LABELS[payment.purpose]}
                            </div>
                          </td>
                          <td className="font-bold tabular-nums">
                            {formatAdminBdt(payment.amountBdt)}
                          </td>
                          <td>
                            {payment.transactionId ? (
                              <div className="font-mono text-xs font-semibold">
                                {payment.transactionId}
                              </div>
                            ) : null}
                            {payment.senderNumber ? (
                              <div
                                className="font-mono text-[11px]"
                                style={{ color: "var(--gd-muted)" }}
                              >
                                From {payment.senderNumber}
                              </div>
                            ) : null}
                            {payment.notes ? (
                              <div
                                className="mt-0.5 text-[11px]"
                                style={{ color: "var(--gd-muted)" }}
                              >
                                {payment.notes}
                              </div>
                            ) : null}
                            {!payment.transactionId &&
                            !payment.senderNumber &&
                            !payment.notes ? (
                              <span style={{ color: "var(--gd-muted)" }}>
                                —
                              </span>
                            ) : null}
                          </td>
                          <td>
                            <div>
                              {payment.holderUser
                                ? payment.holderUser.name
                                : payment.holderType === "COURIER"
                                  ? (payment.courierName ?? "Pathao")
                                  : payment.holderType === "CUSTOMER_DUE"
                                    ? "Customer due"
                                    : "Unassigned"}
                            </div>
                            {payment.verifiedBy ? (
                              <div
                                className="text-[11px]"
                                style={{ color: "var(--gd-muted)" }}
                              >
                                By {payment.verifiedBy.name}
                              </div>
                            ) : null}
                          </td>
                          <td>
                            <span
                              className="gd-status"
                              data-state={
                                PAYMENT_RECORD_STATUS_TONE[payment.status]
                              }
                            >
                              <i aria-hidden="true" />
                              {PAYMENT_RECORD_STATUS_LABELS[payment.status]}
                            </span>
                          </td>
                          <td>
                            <div className="flex flex-wrap gap-1.5">
                              {payment.status === "PENDING_VERIFICATION" ? (
                                <>
                                  <button
                                    className="gd-primary"
                                    onClick={() =>
                                      setActiveModal({
                                        kind: "verify",
                                        payment,
                                        decision: "VERIFY",
                                      })
                                    }
                                    style={{
                                      minBlockSize: "32px",
                                      padding: "4px 10px",
                                    }}
                                    type="button"
                                  >
                                    <Check aria-hidden="true" />
                                    Verify
                                  </button>
                                  <button
                                    className="gd-secondary"
                                    onClick={() =>
                                      setActiveModal({
                                        kind: "verify",
                                        payment,
                                        decision: "REJECT",
                                      })
                                    }
                                    style={{
                                      minBlockSize: "32px",
                                      padding: "4px 10px",
                                    }}
                                    type="button"
                                  >
                                    <X aria-hidden="true" />
                                    Reject
                                  </button>
                                </>
                              ) : payment.status === "DUE_FROM_COURIER" ||
                                payment.status === "DUE_FROM_CUSTOMER" ? (
                                <button
                                  className="gd-primary"
                                  onClick={() =>
                                    setActiveModal({
                                      kind: "settle",
                                      payment,
                                    })
                                  }
                                  style={{
                                    minBlockSize: "32px",
                                    padding: "4px 10px",
                                  }}
                                  type="button"
                                >
                                  <CircleDollarSign aria-hidden="true" />
                                  Settle
                                </button>
                              ) : (
                                <span
                                  className="text-xs"
                                  style={{ color: "var(--gd-muted)" }}
                                >
                                  —
                                </span>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {/* Post-Dispatch Return Inspection (explicit RESELLABLE vs DAMAGED) */}
            {order.status === "RETURNED" && uninspectedBatches.length > 0 ? (
              <section
                className="gd-panel"
                style={{ borderColor: "var(--gd-coral)" }}
              >
                <div className="gd-panel-head">
                  <div>
                    <h2>Return Inspection Required</h2>
                    <p>
                      Choose resellable vs. damaged counts per batch before any
                      stock is restored.
                    </p>
                  </div>
                </div>

                <form
                  className="flex flex-col gap-3"
                  onSubmit={handleReturnInspectionSubmit}
                >
                  {uninspectedBatches.map((batch) => {
                    const draft = inspectionDrafts[batch.orderItemBatchId] ?? {
                      resellable: 0,
                      damaged: 0,
                      reason: "",
                    };
                    const sum = draft.resellable + draft.damaged;
                    const overLimit = sum > batch.uninspectedQty;

                    const setDraft = (patch: Partial<InspectionDraft>) => {
                      setInspectionDrafts((prev) => ({
                        ...prev,
                        [batch.orderItemBatchId]: {
                          ...draft,
                          ...patch,
                        },
                      }));
                    };

                    return (
                      <div
                        className="flex flex-col gap-3 rounded-xl border p-3.5"
                        key={batch.orderItemBatchId}
                        style={{
                          borderColor: overLimit
                            ? "var(--gd-coral)"
                            : "var(--gd-line)",
                          background: "var(--gd-inner)",
                        }}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <div className="font-semibold">
                              {batch.productName} · {batch.sizeLabel}
                            </div>
                            <div
                              className="font-mono text-[11px]"
                              style={{ color: "var(--gd-muted)" }}
                            >
                              Batch {batch.batchNumber} · Uninspected:{" "}
                              {batch.uninspectedQty} of {batch.quantity}
                            </div>
                          </div>
                          {overLimit ? (
                            <span
                              className="text-xs font-semibold"
                              style={{ color: "var(--gd-coral)" }}
                            >
                              Exceeds {batch.uninspectedQty} uninspected
                            </span>
                          ) : null}
                        </div>

                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                          <div className="flex flex-col gap-1">
                            <Label
                              htmlFor={`resell-${batch.orderItemBatchId}`}
                            >
                              Resellable (restock)
                            </Label>
                            <Input
                              id={`resell-${batch.orderItemBatchId}`}
                              max={batch.uninspectedQty}
                              min={0}
                              onChange={(e) =>
                                setDraft({
                                  resellable: Math.max(
                                    0,
                                    Number.parseInt(e.target.value || "0", 10) ||
                                      0,
                                  ),
                                })
                              }
                              type="number"
                              value={draft.resellable}
                            />
                          </div>

                          <div className="flex flex-col gap-1">
                            <Label
                              htmlFor={`damaged-${batch.orderItemBatchId}`}
                            >
                              Damaged (write-off)
                            </Label>
                            <Input
                              id={`damaged-${batch.orderItemBatchId}`}
                              max={batch.uninspectedQty}
                              min={0}
                              onChange={(e) =>
                                setDraft({
                                  damaged: Math.max(
                                    0,
                                    Number.parseInt(e.target.value || "0", 10) ||
                                      0,
                                  ),
                                })
                              }
                              type="number"
                              value={draft.damaged}
                            />
                          </div>

                          <div className="flex flex-col gap-1">
                            <Label
                              htmlFor={`reason-${batch.orderItemBatchId}`}
                            >
                              Damage reason{" "}
                              {draft.damaged > 0 ? "*" : "(if damaged)"}
                            </Label>
                            <Input
                              disabled={draft.damaged === 0}
                              id={`reason-${batch.orderItemBatchId}`}
                              maxLength={300}
                              onChange={(e) =>
                                setDraft({ reason: e.target.value })
                              }
                              placeholder="e.g. Leaked in transit"
                              value={draft.reason}
                            />
                          </div>
                        </div>
                      </div>
                    );
                  })}

                  <div className="flex justify-end">
                    <button
                      className="gd-primary"
                      disabled={inspectSaving}
                      type="submit"
                    >
                      {inspectSaving ? (
                        <Loader2
                          aria-hidden="true"
                          className="animate-spin"
                        />
                      ) : (
                        <Check aria-hidden="true" />
                      )}
                      {inspectSaving ? "Saving…" : "Record inspection"}
                    </button>
                  </div>
                </form>
              </section>
            ) : null}

            {/* Stock Movements & Audit Log */}
            <section className="gd-panel">
              <div className="gd-panel-head">
                <div>
                  <h2>Stock Movements &amp; Audit History</h2>
                  <p>
                    {order.stockMovements.length} stock movements ·{" "}
                    {order.auditLogs.length} audit entries
                  </p>
                </div>
              </div>

              {order.auditLogs.length > 0 ? (
                <div className="flex flex-col gap-2">
                  {order.auditLogs.slice(0, 12).map((log) => (
                    <div
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs"
                      key={log.id}
                      style={{
                        borderColor: "var(--gd-line)",
                        background: "var(--gd-inner)",
                      }}
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <ClipboardList
                          aria-hidden="true"
                          className="size-3.5 shrink-0"
                          style={{ color: "var(--gd-muted)" }}
                        />
                        <span className="font-mono font-semibold">
                          {log.action}
                        </span>
                        {log.reason ? (
                          <span style={{ color: "var(--gd-muted)" }}>
                            — {log.reason}
                          </span>
                        ) : null}
                      </div>
                      <span
                        className="text-[11px]"
                        style={{ color: "var(--gd-muted)" }}
                      >
                        {log.actorName ?? "System"} ·{" "}
                        {formatDhakaDateTime(log.createdAt)}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs" style={{ color: "var(--gd-muted)" }}>
                  No audit events logged yet.
                </p>
              )}
            </section>
          </div>

          {/* RIGHT COLUMN (1/3): Status Actions + Customer & Notes */}
          <div className="flex flex-col gap-4">
            {/* Fulfillment / Status Transitions */}
            <section className="gd-panel">
              <div className="gd-panel-head">
                <div>
                  <h2>Order Actions</h2>
                  <p>Allowed next steps from {ORDER_STATUS_LABELS[order.status]}</p>
                </div>
              </div>

              {order.allowedNextStatuses.length === 0 ? (
                <p className="text-xs" style={{ color: "var(--gd-muted)" }}>
                  This order is in a terminal status (
                  {ORDER_STATUS_LABELS[order.status]}). No further status
                  transitions are allowed.
                </p>
              ) : (
                <div className="flex flex-col gap-2.5">
                  {order.allowedNextStatuses.includes("CONFIRMED") ? (
                    <>
                      {advanceGateBlocked ? (
                        <div
                          className="rounded-xl border p-3 text-xs"
                          style={{
                            borderColor: "var(--gd-ochre)",
                            background:
                              "color-mix(in srgb, var(--gd-ochre) 10%, transparent)",
                          }}
                        >
                          <div className="flex items-start gap-2 font-semibold">
                            <ShieldAlert
                              aria-hidden="true"
                              className="mt-0.5 size-4 shrink-0"
                              style={{ color: "var(--gd-ochre)" }}
                            />
                            <span>
                              Outside Dhaka advance (
                              {formatAdminBdt(order.advanceRequiredBdt)}) is not
                              yet verified. Verify the payment first or use an
                              audited override.
                            </span>
                          </div>
                        </div>
                      ) : null}

                      <button
                        className="gd-primary w-full"
                        disabled={actionPending}
                        onClick={() => {
                          if (advanceGateBlocked) {
                            setActiveModal({ kind: "confirm-override" });
                          } else {
                            void runDirectStatusTransition("CONFIRMED");
                          }
                        }}
                        type="button"
                      >
                        {actionPending ? (
                          <Loader2
                            aria-hidden="true"
                            className="animate-spin"
                          />
                        ) : (
                          <CheckCircle2 aria-hidden="true" />
                        )}
                        {advanceGateBlocked
                          ? "Confirm (override advance)"
                          : "Confirm order"}
                      </button>
                    </>
                  ) : null}

                  {order.allowedNextStatuses.includes("PACKED") ? (
                    <button
                      className="gd-primary w-full"
                      disabled={actionPending}
                      onClick={() => void runDirectStatusTransition("PACKED")}
                      type="button"
                    >
                      {actionPending ? (
                        <Loader2 aria-hidden="true" className="animate-spin" />
                      ) : (
                        <PackageCheck aria-hidden="true" />
                      )}
                      Mark as packed
                    </button>
                  ) : null}

                  {order.allowedNextStatuses.includes("SENT_TO_PATHAO") ? (
                    <button
                      className="gd-primary w-full"
                      disabled={actionPending}
                      onClick={() => setActiveModal({ kind: "dispatch" })}
                      type="button"
                    >
                      <Truck aria-hidden="true" />
                      Dispatch (Sent to Pathao)
                    </button>
                  ) : null}

                  {order.allowedNextStatuses.includes("DELIVERED") ? (
                    <button
                      className="gd-primary w-full"
                      disabled={actionPending}
                      onClick={() =>
                        void runDirectStatusTransition("DELIVERED")
                      }
                      type="button"
                    >
                      {actionPending ? (
                        <Loader2 aria-hidden="true" className="animate-spin" />
                      ) : (
                        <Check aria-hidden="true" />
                      )}
                      Mark delivered
                    </button>
                  ) : null}

                  {order.allowedNextStatuses.includes("CANCELLED") ? (
                    <button
                      className="gd-secondary w-full"
                      disabled={actionPending}
                      onClick={() => setActiveModal({ kind: "cancel" })}
                      style={{
                        borderColor: "var(--gd-coral)",
                        color: "var(--gd-coral)",
                      }}
                      type="button"
                    >
                      <XCircle aria-hidden="true" />
                      Cancel &amp; release stock
                    </button>
                  ) : null}

                  {order.allowedNextStatuses.includes("RETURNED") ? (
                    <button
                      className="gd-secondary w-full"
                      disabled={actionPending}
                      onClick={() => setActiveModal({ kind: "return" })}
                      style={{
                        borderColor: "var(--gd-coral)",
                        color: "var(--gd-coral)",
                      }}
                      type="button"
                    >
                      <RotateCcw aria-hidden="true" />
                      Mark returned
                    </button>
                  ) : null}
                </div>
              )}

              {/* Timeline */}
              <div
                className="mt-4 flex flex-col gap-1 border-t pt-3 text-[11px]"
                style={{
                  borderColor: "var(--gd-line)",
                  color: "var(--gd-muted)",
                }}
              >
                <div>Created: {formatDhakaDateTime(order.timestamps.createdAt)}</div>
                {order.timestamps.confirmedAt ? (
                  <div>
                    Confirmed: {formatDhakaDateTime(order.timestamps.confirmedAt)}
                    {order.confirmedBy ? ` (${order.confirmedBy.name})` : ""}
                  </div>
                ) : null}
                {order.timestamps.packedAt ? (
                  <div>Packed: {formatDhakaDateTime(order.timestamps.packedAt)}</div>
                ) : null}
                {order.timestamps.dispatchedAt ? (
                  <div>
                    Dispatched:{" "}
                    {formatDhakaDateTime(order.timestamps.dispatchedAt)}
                  </div>
                ) : null}
                {order.timestamps.deliveredAt ? (
                  <div>
                    Delivered: {formatDhakaDateTime(order.timestamps.deliveredAt)}
                  </div>
                ) : null}
                {order.timestamps.cancelledAt ? (
                  <div>
                    Cancelled: {formatDhakaDateTime(order.timestamps.cancelledAt)}
                  </div>
                ) : null}
                {order.timestamps.returnedAt ? (
                  <div>
                    Returned: {formatDhakaDateTime(order.timestamps.returnedAt)}
                  </div>
                ) : null}
              </div>
            </section>

            {/* Customer & Notes Panel */}
            <section className="gd-panel">
              <div className="gd-panel-head">
                <div>
                  <h2>Customer &amp; Notes</h2>
                </div>
              </div>

              <div className="flex flex-col gap-2 text-xs">
                <div>
                  <span style={{ color: "var(--gd-muted)" }}>Name: </span>
                  <span className="font-semibold">
                    {order.shippingName ??
                      order.customer?.name ??
                      "Anonymous quick sale"}
                  </span>
                </div>
                {order.shippingPhone || order.customer?.phone ? (
                  <div>
                    <span style={{ color: "var(--gd-muted)" }}>Phone: </span>
                    <span className="font-mono font-semibold">
                      {order.shippingPhone ?? order.customer?.phone}
                    </span>
                  </div>
                ) : null}
                {order.shippingAddress ? (
                  <div>
                    <span style={{ color: "var(--gd-muted)" }}>Address: </span>
                    <span>{order.shippingAddress}</span>
                  </div>
                ) : null}
                {order.customerNote ? (
                  <div
                    className="mt-1 rounded-xl border p-2.5"
                    style={{
                      borderColor: "var(--gd-line)",
                      background: "var(--gd-inner)",
                    }}
                  >
                    <div
                      className="text-[11px] font-semibold"
                      style={{ color: "var(--gd-muted)" }}
                    >
                      Customer delivery note
                    </div>
                    <p className="mt-1">{order.customerNote}</p>
                  </div>
                ) : null}
              </div>

              <form
                className="mt-4 flex flex-col gap-3 border-t pt-4"
                onSubmit={handleSaveNotes}
                style={{ borderColor: "var(--gd-line)" }}
              >
                <div className="flex flex-col gap-1">
                  <Label htmlFor="order-courier-name">Courier</Label>
                  <Input
                    id="order-courier-name"
                    maxLength={80}
                    onChange={(e) => setCourierDraft(e.target.value)}
                    placeholder="Pathao"
                    value={courierDraft}
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <Label htmlFor="order-tracking-number">Tracking number</Label>
                  <Input
                    id="order-tracking-number"
                    maxLength={100}
                    onChange={(e) => setTrackingDraft(e.target.value)}
                    placeholder="Consignment / tracking ID"
                    value={trackingDraft}
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <Label htmlFor="order-admin-note">Internal admin note</Label>
                  <Textarea
                    id="order-admin-note"
                    maxLength={500}
                    onChange={(e) => setAdminNoteDraft(e.target.value)}
                    placeholder="Internal note visible only to Owners"
                    rows={3}
                    value={adminNoteDraft}
                  />
                </div>
                <button
                  className="gd-secondary w-full"
                  disabled={notesSaving}
                  type="submit"
                >
                  {notesSaving ? (
                    <Loader2 aria-hidden="true" className="animate-spin" />
                  ) : (
                    <Save aria-hidden="true" />
                  )}
                  {notesSaving ? "Saving…" : "Save notes & tracking"}
                </button>
              </form>
            </section>
          </div>
        </div>
      </div>

      {/* MODALS */}
      {activeModal?.kind === "verify" ? (
        <VerifyPaymentModal
          decision={activeModal.decision}
          onClose={() => setActiveModal(null)}
          onSuccess={(updatedOrder) => {
            syncEditableFields(updatedOrder);
            setActiveModal(null);
            setBannerError(null);
            setBannerSuccess(
              activeModal.decision === "VERIFY"
                ? "Payment verified and attributed to partner."
                : "Payment rejected.",
            );
          }}
          orderId={order.id}
          partners={order.availablePartners}
          payment={activeModal.payment}
        />
      ) : null}

      {activeModal?.kind === "settle" ? (
        <SettlePaymentModal
          onClose={() => setActiveModal(null)}
          onSuccess={(updatedOrder) => {
            syncEditableFields(updatedOrder);
            setActiveModal(null);
            setBannerError(null);
            setBannerSuccess("Due balance settled into partner custody.");
          }}
          orderId={order.id}
          partners={order.availablePartners}
          payment={activeModal.payment}
        />
      ) : null}

      {activeModal?.kind === "record-payment" ? (
        <RecordPaymentModal
          defaultAmount={Math.max(1, order.paymentSummary.remainingBdt)}
          onClose={() => setActiveModal(null)}
          onSuccess={(updatedOrder) => {
            syncEditableFields(updatedOrder);
            setActiveModal(null);
            setBannerError(null);
            setBannerSuccess("Payment recorded.");
          }}
          orderId={order.id}
          partners={order.availablePartners}
        />
      ) : null}

      {activeModal?.kind === "confirm-override" ? (
        <ConfirmOverrideModal
          advanceRequiredBdt={order.advanceRequiredBdt}
          onClose={() => setActiveModal(null)}
          onSuccess={(updatedOrder) => {
            syncEditableFields(updatedOrder);
            setActiveModal(null);
            setBannerError(null);
            setBannerSuccess("Order confirmed with advance check override.");
          }}
          orderId={order.id}
        />
      ) : null}

      {activeModal?.kind === "dispatch" ? (
        <DispatchModal
          onClose={() => setActiveModal(null)}
          onSuccess={(updatedOrder, stockChanged) => {
            syncEditableFields(updatedOrder);
            setActiveModal(null);
            setBannerError(null);
            setBannerSuccess(
              "Order dispatched (Sent to Pathao) and batch stock deducted.",
            );
            if (stockChanged) safeRevalidatePublicProducts();
          }}
          order={order}
        />
      ) : null}

      {activeModal?.kind === "cancel" ? (
        <ReasonStatusModal
          confirmLabel="Cancel order & release stock"
          description="Reserved stock will be released immediately so those bottles are available for other orders."
          onClose={() => setActiveModal(null)}
          onSuccess={(updatedOrder, stockChanged) => {
            syncEditableFields(updatedOrder);
            setActiveModal(null);
            setBannerError(null);
            setBannerSuccess("Order cancelled and reserved stock released.");
            if (stockChanged) safeRevalidatePublicProducts();
          }}
          orderId={order.id}
          placeholder="e.g. Customer requested cancellation before dispatch"
          targetStatus="CANCELLED"
          title="Cancel order"
        />
      ) : null}

      {activeModal?.kind === "return" ? (
        <ReasonStatusModal
          confirmLabel="Mark order as returned"
          description="Any unsettled COD due from courier will be voided. Stock is NOT restored until you inspect each batch as resellable or damaged."
          onClose={() => setActiveModal(null)}
          onSuccess={(updatedOrder, stockChanged) => {
            syncEditableFields(updatedOrder);
            setActiveModal(null);
            setBannerError(null);
            setBannerSuccess(
              "Order marked returned. Inspect returned batches below to restock or write off.",
            );
            if (stockChanged) safeRevalidatePublicProducts();
          }}
          orderId={order.id}
          placeholder="e.g. Customer refused parcel at delivery"
          targetStatus="RETURNED"
          title="Mark order returned"
        />
      ) : null}
    </>
  );
}

// ---------------------------------------------------------------------------
// Sub-Dialogs (each guarded with synchronous ref lock + disabled submit)
// ---------------------------------------------------------------------------

function VerifyPaymentModal({
  orderId,
  payment,
  decision,
  partners,
  onClose,
  onSuccess,
}: {
  orderId: string;
  payment: AdminOrderDetailPayment;
  decision: "VERIFY" | "REJECT";
  partners: AdminOrderDetail["availablePartners"];
  onClose: () => void;
  onSuccess: (order: AdminOrderDetail) => void;
}) {
  const [partnerId, setPartnerId] = useState(partners[0]?.id ?? "");
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lockRef = useRef(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (lockRef.current) return;

    if (decision === "VERIFY" && !partnerId) {
      setError("Select which partner received this payment.");
      return;
    }
    if (decision === "REJECT" && note.trim().length < 2) {
      setError("Add a short reason when rejecting a payment.");
      return;
    }

    lockRef.current = true;
    setSubmitting(true);
    setError(null);

    try {
      const res = await fetch(
        `/api/admin/orders/${encodeURIComponent(orderId)}/payments/${encodeURIComponent(payment.id)}/verify`,
        {
          method: "PATCH",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            decision,
            ...(decision === "VERIFY" ? { receivedByPartnerId: partnerId } : {}),
            ...(note.trim() ? { note: note.trim() } : {}),
          }),
        },
      );
      const body = (await res.json().catch(() => null)) as {
        order?: AdminOrderDetail;
        error?: string;
      } | null;

      if (!res.ok || !body?.order) {
        throw new Error(body?.error ?? "Could not update payment status.");
      }

      onSuccess(body.order);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not update payment status.",
      );
    } finally {
      lockRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <AdminOrderDialog
      onClose={onClose}
      title={decision === "VERIFY" ? "Verify payment" : "Reject payment"}
    >
      <form className="flex flex-col gap-4" onSubmit={handleSubmit}>
        <div
          className="rounded-xl border p-3 text-xs"
          style={{
            borderColor: "var(--gd-line)",
            background: "var(--gd-inner)",
          }}
        >
          <div className="font-semibold">
            {PAYMENT_METHOD_LABELS[payment.method]} ·{" "}
            {formatAdminBdt(payment.amountBdt)}
          </div>
          {payment.transactionId ? (
            <div className="mt-1 font-mono">TrxID: {payment.transactionId}</div>
          ) : null}
          {payment.senderNumber ? (
            <div className="font-mono" style={{ color: "var(--gd-muted)" }}>
              Sender: {payment.senderNumber}
            </div>
          ) : null}
        </div>

        {decision === "VERIFY" ? (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="verify-partner">Received by partner *</Label>
            <select
              className="gd-filter w-full"
              id="verify-partner"
              onChange={(e) => setPartnerId(e.target.value)}
              required
              style={{ minBlockSize: "40px", paddingInline: "10px" }}
              value={partnerId}
            >
              <option value="">Select partner…</option>
              {partners.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
        ) : null}

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="verify-note">
            {decision === "REJECT" ? "Rejection reason *" : "Note (optional)"}
          </Label>
          <Textarea
            id="verify-note"
            maxLength={300}
            onChange={(e) => setNote(e.target.value)}
            placeholder={
              decision === "REJECT"
                ? "e.g. TrxID not found in bKash statement"
                : "e.g. Matched in bKash statement"
            }
            required={decision === "REJECT"}
            rows={2}
            value={note}
          />
        </div>

        {error ? (
          <p className="text-xs font-semibold" role="alert" style={{ color: "var(--gd-coral)" }}>
            {error}
          </p>
        ) : null}

        <div className="flex justify-end gap-2">
          <button
            className="gd-secondary"
            disabled={submitting}
            onClick={onClose}
            type="button"
          >
            Cancel
          </button>
          <button className="gd-primary" disabled={submitting} type="submit">
            {submitting ? (
              <Loader2 aria-hidden="true" className="animate-spin" />
            ) : null}
            {submitting
              ? "Saving…"
              : decision === "VERIFY"
                ? "Confirm verification"
                : "Reject payment"}
          </button>
        </div>
      </form>
    </AdminOrderDialog>
  );
}

function SettlePaymentModal({
  orderId,
  payment,
  partners,
  onClose,
  onSuccess,
}: {
  orderId: string;
  payment: AdminOrderDetailPayment;
  partners: AdminOrderDetail["availablePartners"];
  onClose: () => void;
  onSuccess: (order: AdminOrderDetail) => void;
}) {
  const [partnerId, setPartnerId] = useState(partners[0]?.id ?? "");
  const [method, setMethod] = useState<"CASH" | "BKASH" | "NAGAD">("CASH");
  const [transactionId, setTransactionId] = useState("");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lockRef = useRef(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (lockRef.current) return;
    if (!partnerId) {
      setError("Select which partner received this money.");
      return;
    }

    lockRef.current = true;
    setSubmitting(true);
    setError(null);

    try {
      const res = await fetch(
        `/api/admin/orders/${encodeURIComponent(orderId)}/payments/${encodeURIComponent(payment.id)}/settle`,
        {
          method: "PATCH",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            receivedByPartnerId: partnerId,
            method,
            ...(transactionId.trim()
              ? { transactionId: transactionId.trim() }
              : {}),
            ...(notes.trim() ? { notes: notes.trim() } : {}),
          }),
        },
      );
      const body = (await res.json().catch(() => null)) as {
        order?: AdminOrderDetail;
        error?: string;
      } | null;

      if (!res.ok || !body?.order) {
        throw new Error(body?.error ?? "Could not settle due payment.");
      }

      onSuccess(body.order);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not settle due payment.",
      );
    } finally {
      lockRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <AdminOrderDialog onClose={onClose} title="Settle due payment">
      <form className="flex flex-col gap-4" onSubmit={handleSubmit}>
        <p className="text-xs" style={{ color: "var(--gd-muted)" }}>
          Recording settlement of{" "}
          <strong style={{ color: "var(--gd-ink)" }}>
            {formatAdminBdt(payment.amountBdt)}
          </strong>{" "}
          ({PAYMENT_RECORD_STATUS_LABELS[payment.status]}).
        </p>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="settle-partner">Received by partner *</Label>
          <select
            className="gd-filter w-full"
            id="settle-partner"
            onChange={(e) => setPartnerId(e.target.value)}
            required
            style={{ minBlockSize: "40px", paddingInline: "10px" }}
            value={partnerId}
          >
            <option value="">Select partner…</option>
            {partners.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="settle-method">Settlement method *</Label>
          <select
            className="gd-filter w-full"
            id="settle-method"
            onChange={(e) =>
              setMethod(e.target.value as "CASH" | "BKASH" | "NAGAD")
            }
            style={{ minBlockSize: "40px", paddingInline: "10px" }}
            value={method}
          >
            <option value="CASH">Cash / Bank payout</option>
            <option value="BKASH">bKash</option>
            <option value="NAGAD">Nagad</option>
          </select>
        </div>

        {method !== "CASH" ? (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="settle-tx">Transaction ID (optional)</Label>
            <Input
              id="settle-tx"
              maxLength={24}
              onChange={(e) => setTransactionId(e.target.value)}
              placeholder="e.g. BL72X9K4MQ"
              value={transactionId}
            />
          </div>
        ) : null}

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="settle-notes">Notes (optional)</Label>
          <Input
            id="settle-notes"
            maxLength={300}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="e.g. Pathao weekly remittance"
            value={notes}
          />
        </div>

        {error ? (
          <p className="text-xs font-semibold" role="alert" style={{ color: "var(--gd-coral)" }}>
            {error}
          </p>
        ) : null}

        <div className="flex justify-end gap-2">
          <button
            className="gd-secondary"
            disabled={submitting}
            onClick={onClose}
            type="button"
          >
            Cancel
          </button>
          <button className="gd-primary" disabled={submitting} type="submit">
            {submitting ? (
              <Loader2 aria-hidden="true" className="animate-spin" />
            ) : null}
            {submitting ? "Saving…" : "Mark settled"}
          </button>
        </div>
      </form>
    </AdminOrderDialog>
  );
}

function RecordPaymentModal({
  orderId,
  defaultAmount,
  partners,
  onClose,
  onSuccess,
}: {
  orderId: string;
  defaultAmount: number;
  partners: AdminOrderDetail["availablePartners"];
  onClose: () => void;
  onSuccess: (order: AdminOrderDetail) => void;
}) {
  const [method, setMethod] = useState<AdminPaymentMethod>("CASH");
  const [purpose, setPurpose] = useState<AdminPaymentPurpose>("ORDER_PAYMENT");
  const [status, setStatus] = useState<
    Exclude<AdminPaymentRecordStatus, "REJECTED">
  >("VERIFIED");
  const [amountBdt, setAmountBdt] = useState(String(defaultAmount));
  const [partnerId, setPartnerId] = useState(partners[0]?.id ?? "");
  const [senderNumber, setSenderNumber] = useState("");
  const [transactionId, setTransactionId] = useState("");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lockRef = useRef(false);

  const needsPartner = status === "VERIFIED" || status === "REFUNDED";

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (lockRef.current) return;

    const amount = Number.parseInt(amountBdt, 10);
    if (!Number.isInteger(amount) || amount < 1) {
      setError("Enter a valid whole taka amount (at least ৳1).");
      return;
    }
    if (needsPartner && !partnerId) {
      setError("Select which partner received or issued this payment.");
      return;
    }

    lockRef.current = true;
    setSubmitting(true);
    setError(null);

    try {
      const res = await fetch(
        `/api/admin/orders/${encodeURIComponent(orderId)}/payments`,
        {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            method,
            purpose,
            status,
            amountBdt: amount,
            ...(needsPartner ? { receivedByPartnerId: partnerId } : {}),
            ...(senderNumber.trim() ? { senderNumber: senderNumber.trim() } : {}),
            ...(transactionId.trim()
              ? { transactionId: transactionId.trim() }
              : {}),
            ...(notes.trim() ? { notes: notes.trim() } : {}),
          }),
        },
      );
      const body = (await res.json().catch(() => null)) as {
        order?: AdminOrderDetail;
        error?: string;
      } | null;

      if (!res.ok || !body?.order) {
        throw new Error(body?.error ?? "Could not record payment.");
      }

      onSuccess(body.order);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not record payment.",
      );
    } finally {
      lockRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <AdminOrderDialog onClose={onClose} title="Record payment">
      <form className="flex flex-col gap-3.5" onSubmit={handleSubmit}>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-1">
            <Label htmlFor="rec-method">Method</Label>
            <select
              className="gd-filter w-full"
              id="rec-method"
              onChange={(e) => setMethod(e.target.value as AdminPaymentMethod)}
              style={{ minBlockSize: "40px", paddingInline: "10px" }}
              value={method}
            >
              <option value="CASH">Cash</option>
              <option value="BKASH">bKash</option>
              <option value="NAGAD">Nagad</option>
              <option value="COD">COD</option>
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <Label htmlFor="rec-purpose">Purpose</Label>
            <select
              className="gd-filter w-full"
              id="rec-purpose"
              onChange={(e) =>
                setPurpose(e.target.value as AdminPaymentPurpose)
              }
              style={{ minBlockSize: "40px", paddingInline: "10px" }}
              value={purpose}
            >
              <option value="ORDER_PAYMENT">Order payment</option>
              <option value="ADVANCE_DELIVERY">Advance delivery</option>
              <option value="COD_COLLECTION">COD collection</option>
              <option value="DUE_SETTLEMENT">Due settlement</option>
              <option value="REFUND">Refund</option>
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <Label htmlFor="rec-status">Status</Label>
            <select
              className="gd-filter w-full"
              id="rec-status"
              onChange={(e) =>
                setStatus(
                  e.target.value as Exclude<
                    AdminPaymentRecordStatus,
                    "REJECTED"
                  >,
                )
              }
              style={{ minBlockSize: "40px", paddingInline: "10px" }}
              value={status}
            >
              <option value="VERIFIED">Verified (received)</option>
              <option value="PENDING_VERIFICATION">Pending verification</option>
              <option value="DUE_FROM_COURIER">Due from courier</option>
              <option value="DUE_FROM_CUSTOMER">Due from customer</option>
              <option value="REFUNDED">Refunded</option>
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <Label htmlFor="rec-amount">Amount (৳) *</Label>
            <Input
              id="rec-amount"
              min={1}
              onChange={(e) => setAmountBdt(e.target.value)}
              required
              type="number"
              value={amountBdt}
            />
          </div>
        </div>

        {needsPartner ? (
          <div className="flex flex-col gap-1">
            <Label htmlFor="rec-partner">Partner *</Label>
            <select
              className="gd-filter w-full"
              id="rec-partner"
              onChange={(e) => setPartnerId(e.target.value)}
              required
              style={{ minBlockSize: "40px", paddingInline: "10px" }}
              value={partnerId}
            >
              <option value="">Select partner…</option>
              {partners.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
        ) : null}

        {method === "BKASH" || method === "NAGAD" ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1">
              <Label htmlFor="rec-sender">Sender number</Label>
              <Input
                id="rec-sender"
                onChange={(e) => setSenderNumber(e.target.value)}
                placeholder="01712345678"
                value={senderNumber}
              />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="rec-tx">
                Transaction ID {status === "PENDING_VERIFICATION" ? "*" : ""}
              </Label>
              <Input
                id="rec-tx"
                maxLength={24}
                onChange={(e) => setTransactionId(e.target.value)}
                placeholder="BL72X9K4MQ"
                required={status === "PENDING_VERIFICATION"}
                value={transactionId}
              />
            </div>
          </div>
        ) : null}

        <div className="flex flex-col gap-1">
          <Label htmlFor="rec-notes">Notes (optional)</Label>
          <Input
            id="rec-notes"
            maxLength={300}
            onChange={(e) => setNotes(e.target.value)}
            value={notes}
          />
        </div>

        {error ? (
          <p className="text-xs font-semibold" role="alert" style={{ color: "var(--gd-coral)" }}>
            {error}
          </p>
        ) : null}

        <div className="flex justify-end gap-2">
          <button
            className="gd-secondary"
            disabled={submitting}
            onClick={onClose}
            type="button"
          >
            Cancel
          </button>
          <button className="gd-primary" disabled={submitting} type="submit">
            {submitting ? (
              <Loader2 aria-hidden="true" className="animate-spin" />
            ) : null}
            {submitting ? "Saving…" : "Save payment"}
          </button>
        </div>
      </form>
    </AdminOrderDialog>
  );
}

function ConfirmOverrideModal({
  orderId,
  advanceRequiredBdt,
  onClose,
  onSuccess,
}: {
  orderId: string;
  advanceRequiredBdt: number;
  onClose: () => void;
  onSuccess: (order: AdminOrderDetail) => void;
}) {
  const [checked, setChecked] = useState(false);
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lockRef = useRef(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (lockRef.current) return;
    if (!checked || reason.trim().length < 3) {
      setError("Check the override confirmation and provide a reason.");
      return;
    }

    lockRef.current = true;
    setSubmitting(true);
    setError(null);

    try {
      const res = await fetch(
        `/api/admin/orders/${encodeURIComponent(orderId)}/status`,
        {
          method: "PATCH",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            status: "CONFIRMED",
            overrideAdvanceCheck: true,
            reason: reason.trim(),
          }),
        },
      );
      const body = (await res.json().catch(() => null)) as {
        order?: AdminOrderDetail;
        error?: string;
      } | null;

      if (!res.ok || !body?.order) {
        throw new Error(body?.error ?? "Could not confirm order.");
      }

      onSuccess(body.order);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not confirm order.");
    } finally {
      lockRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <AdminOrderDialog
      onClose={onClose}
      title="Confirm with advance payment override"
    >
      <form className="flex flex-col gap-4" onSubmit={handleSubmit}>
        <p className="text-xs" style={{ color: "var(--gd-muted)" }}>
          This Outside Dhaka order requires{" "}
          <strong style={{ color: "var(--gd-ink)" }}>
            {formatAdminBdt(advanceRequiredBdt)}
          </strong>{" "}
          verified advance payment. Proceeding without verification will be
          recorded in the audit log.
        </p>

        <div className="flex items-start gap-2.5">
          <Checkbox
            checked={checked}
            id="confirm-advance-override"
            onCheckedChange={(v) => setChecked(v === true)}
          />
          <Label className="text-xs" htmlFor="confirm-advance-override">
            I intentionally override the advance payment check for this order.
          </Label>
        </div>

        <div className="flex flex-col gap-1">
          <Label htmlFor="override-reason">Reason *</Label>
          <Textarea
            id="override-reason"
            maxLength={300}
            onChange={(e) => setReason(e.target.value)}
            placeholder="e.g. Trusted repeat customer approved by partner"
            required
            rows={2}
            value={reason}
          />
        </div>

        {error ? (
          <p className="text-xs font-semibold" role="alert" style={{ color: "var(--gd-coral)" }}>
            {error}
          </p>
        ) : null}

        <div className="flex justify-end gap-2">
          <button
            className="gd-secondary"
            disabled={submitting}
            onClick={onClose}
            type="button"
          >
            Cancel
          </button>
          <button
            className="gd-primary"
            disabled={submitting || !checked}
            type="submit"
          >
            {submitting ? (
              <Loader2 aria-hidden="true" className="animate-spin" />
            ) : null}
            {submitting ? "Confirming…" : "Confirm order"}
          </button>
        </div>
      </form>
    </AdminOrderDialog>
  );
}

function DispatchModal({
  order,
  onClose,
  onSuccess,
}: {
  order: AdminOrderDetail;
  onClose: () => void;
  onSuccess: (order: AdminOrderDetail, stockChanged: boolean) => void;
}) {
  const [courierName, setCourierName] = useState(order.courierName ?? "Pathao");
  const [trackingNumber, setTrackingNumber] = useState(
    order.trackingNumber ?? "",
  );
  const [useCustomBatches, setUseCustomBatches] = useState(false);
  // Key: `${orderItemId}::${batchId}` -> quantity
  const [customQty, setCustomQty] = useState<Record<string, number>>({});
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lockRef = useRef(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (lockRef.current) return;

    let batchAllocations:
      | Array<{ orderItemId: string; batchId: string; quantity: number }>
      | undefined;

    if (useCustomBatches) {
      batchAllocations = [];
      for (const item of order.items) {
        let sum = 0;
        for (const batch of item.suggestedBatches) {
          const qty = Math.max(
            0,
            Math.trunc(customQty[`${item.id}::${batch.id}`] ?? 0),
          );
          if (qty > batch.remainingQty) {
            setError(
              `Batch ${batch.batchNumber} only has ${batch.remainingQty} remaining.`,
            );
            return;
          }
          if (qty > 0) {
            batchAllocations.push({
              orderItemId: item.id,
              batchId: batch.id,
              quantity: qty,
            });
            sum += qty;
          }
        }
        if (sum !== item.quantity) {
          setError(
            `Custom batch quantities for ${item.productName} (${item.sizeLabel}) must total ${item.quantity} (currently ${sum}).`,
          );
          return;
        }
      }
    }

    lockRef.current = true;
    setSubmitting(true);
    setError(null);

    try {
      const res = await fetch(
        `/api/admin/orders/${encodeURIComponent(order.id)}/status`,
        {
          method: "PATCH",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            status: "SENT_TO_PATHAO",
            courierName: courierName.trim() || "Pathao",
            ...(trackingNumber.trim()
              ? { trackingNumber: trackingNumber.trim() }
              : {}),
            ...(batchAllocations ? { batchAllocations } : {}),
          }),
        },
      );
      const body = (await res.json().catch(() => null)) as {
        order?: AdminOrderDetail;
        stockAvailabilityChanged?: boolean;
        error?: string;
      } | null;

      if (!res.ok || !body?.order) {
        throw new Error(body?.error ?? "Could not dispatch order.");
      }

      onSuccess(body.order, body.stockAvailabilityChanged === true);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not dispatch order.",
      );
    } finally {
      lockRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <AdminOrderDialog onClose={onClose} title="Dispatch order (Sent to Pathao)">
      <form className="flex flex-col gap-4" onSubmit={handleSubmit}>
        <p className="text-xs" style={{ color: "var(--gd-muted)" }}>
          Dispatching deducts reserved bottles from batch quantities and records
          the item cost snapshot.
        </p>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="flex flex-col gap-1">
            <Label htmlFor="disp-courier">Courier</Label>
            <Input
              id="disp-courier"
              maxLength={80}
              onChange={(e) => setCourierName(e.target.value)}
              value={courierName}
            />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="disp-tracking">Tracking / Consignment #</Label>
            <Input
              id="disp-tracking"
              maxLength={100}
              onChange={(e) => setTrackingNumber(e.target.value)}
              placeholder="Optional Pathao tracking ID"
              value={trackingNumber}
            />
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Checkbox
            checked={useCustomBatches}
            id="disp-custom-batches"
            onCheckedChange={(v) => setUseCustomBatches(v === true)}
          />
          <Label className="text-xs" htmlFor="disp-custom-batches">
            Choose batches manually (leave unchecked for automatic FIFO)
          </Label>
        </div>

        {useCustomBatches ? (
          <div className="flex flex-col gap-3">
            {order.items.map((item) => {
              const allocated = item.suggestedBatches.reduce(
                (s, b) => s + (customQty[`${item.id}::${b.id}`] ?? 0),
                0,
              );
              return (
                <div
                  className="rounded-xl border p-3 text-xs"
                  key={item.id}
                  style={{
                    borderColor:
                      allocated === item.quantity
                        ? "var(--gd-teal)"
                        : "var(--gd-line)",
                    background: "var(--gd-inner)",
                  }}
                >
                  <div className="mb-2 flex items-center justify-between font-semibold">
                    <span>
                      {item.productName} · {item.sizeLabel}
                    </span>
                    <span className="tabular-nums">
                      {allocated} / {item.quantity}
                    </span>
                  </div>
                  <div className="flex flex-col gap-2">
                    {item.suggestedBatches.map((batch) => {
                      const key = `${item.id}::${batch.id}`;
                      return (
                        <div
                          className="flex items-center justify-between gap-2"
                          key={batch.id}
                        >
                          <span className="font-mono text-[11px]">
                            {batch.batchNumber} (rem {batch.remainingQty})
                          </span>
                          <Input
                            aria-label={`Quantity from ${batch.batchNumber}`}
                            className="w-20"
                            max={Math.min(batch.remainingQty, item.quantity)}
                            min={0}
                            onChange={(e) =>
                              setCustomQty((prev) => ({
                                ...prev,
                                [key]: Math.max(
                                  0,
                                  Number.parseInt(e.target.value || "0", 10) ||
                                    0,
                                ),
                              }))
                            }
                            type="number"
                            value={customQty[key] ?? 0}
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        ) : null}

        {error ? (
          <p className="text-xs font-semibold" role="alert" style={{ color: "var(--gd-coral)" }}>
            {error}
          </p>
        ) : null}

        <div className="flex justify-end gap-2">
          <button
            className="gd-secondary"
            disabled={submitting}
            onClick={onClose}
            type="button"
          >
            Cancel
          </button>
          <button className="gd-primary" disabled={submitting} type="submit">
            {submitting ? (
              <Loader2 aria-hidden="true" className="animate-spin" />
            ) : (
              <Truck aria-hidden="true" />
            )}
            {submitting ? "Dispatching…" : "Confirm dispatch"}
          </button>
        </div>
      </form>
    </AdminOrderDialog>
  );
}

function ReasonStatusModal({
  orderId,
  targetStatus,
  title,
  description,
  placeholder,
  confirmLabel,
  onClose,
  onSuccess,
}: {
  orderId: string;
  targetStatus: "CANCELLED" | "RETURNED";
  title: string;
  description: string;
  placeholder: string;
  confirmLabel: string;
  onClose: () => void;
  onSuccess: (order: AdminOrderDetail, stockChanged: boolean) => void;
}) {
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const lockRef = useRef(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (lockRef.current) return;
    if (reason.trim().length < 3) {
      setError("Enter a short reason (at least 3 characters).");
      return;
    }

    lockRef.current = true;
    setSubmitting(true);
    setError(null);

    try {
      const res = await fetch(
        `/api/admin/orders/${encodeURIComponent(orderId)}/status`,
        {
          method: "PATCH",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            status: targetStatus,
            reason: reason.trim(),
          }),
        },
      );
      const body = (await res.json().catch(() => null)) as {
        order?: AdminOrderDetail;
        stockAvailabilityChanged?: boolean;
        error?: string;
      } | null;

      if (!res.ok || !body?.order) {
        throw new Error(body?.error ?? "Could not update order status.");
      }

      onSuccess(body.order, body.stockAvailabilityChanged === true);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not update order status.",
      );
    } finally {
      lockRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <AdminOrderDialog onClose={onClose} title={title}>
      <form className="flex flex-col gap-4" onSubmit={handleSubmit}>
        <p className="text-xs" style={{ color: "var(--gd-muted)" }}>
          {description}
        </p>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="status-reason">Reason *</Label>
          <Textarea
            id="status-reason"
            maxLength={300}
            onChange={(e) => setReason(e.target.value)}
            placeholder={placeholder}
            required
            rows={2}
            value={reason}
          />
        </div>

        {error ? (
          <p className="text-xs font-semibold" role="alert" style={{ color: "var(--gd-coral)" }}>
            {error}
          </p>
        ) : null}

        <div className="flex justify-end gap-2">
          <button
            className="gd-secondary"
            disabled={submitting}
            onClick={onClose}
            type="button"
          >
            Back
          </button>
          <button className="gd-primary" disabled={submitting} type="submit">
            {submitting ? (
              <Loader2 aria-hidden="true" className="animate-spin" />
            ) : null}
            {submitting ? "Updating…" : confirmLabel}
          </button>
        </div>
      </form>
    </AdminOrderDialog>
  );
}
