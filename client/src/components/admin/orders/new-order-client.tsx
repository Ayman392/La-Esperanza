"use client";

import {
  AlertTriangle,
  ArrowLeft,
  Gift,
  Loader2,
  PackagePlus,
  Plus,
  ShoppingBag,
  Trash2,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useMemo, useRef, useState } from "react";
import AdminPageHeader from "@/components/admin/admin-page-header";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  formatAdminBdt,
  type AdminBundleType,
  type AdminOrderDetail,
  type AdminOrdersMetaResponse,
} from "@/lib/admin-orders-types";
import { triggerPublicProductsRevalidate } from "@/lib/revalidate-public-products";

interface NewOrderClientProps {
  meta: AdminOrdersMetaResponse;
}

type ManualChannel = "QUICK_SALE" | "WHATSAPP" | "MESSENGER" | "OTHER_SOCIAL";
type ManualDeliveryArea = "INSIDE_DHAKA" | "OUTSIDE_DHAKA";
type DiscountMode = "NONE" | "FIXED" | "PERCENT";
type PaymentOptionMode =
  | "NONE"
  | "PAID"
  | "PENDING_VERIFICATION"
  | "DUE_FROM_CUSTOMER";

interface LineDraft {
  key: string;
  variantId: string;
  quantity: number;
}

interface BundleDraft {
  key: string;
  bundleType: AdminBundleType;
  slotVariantIds: [string, string, string];
}

function generateClientIdempotencyKey(): string {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return crypto.randomUUID();
  }
  return `adm-ord-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export default function NewOrderClient({ meta }: NewOrderClientProps) {
  const router = useRouter();
  const { availablePartners, storeSettings, variants } = meta;

  const variantsById = useMemo(
    () => new Map(variants.map((v) => [v.variantId, v])),
    [variants],
  );
  const bottle15Variants = useMemo(
    () => variants.filter((v) => v.sizeType === "BOTTLE_15ML"),
    [variants],
  );
  const bottle30Variants = useMemo(
    () => variants.filter((v) => v.sizeType === "BOTTLE_30ML"),
    [variants],
  );
  const testerVariants = useMemo(
    () => variants.filter((v) => v.sizeType === "TESTER_1_5ML"),
    [variants],
  );

  const defaultVariantId =
    variants.find((v) => v.availableStock > 0)?.variantId ??
    variants[0]?.variantId ??
    "";

  const [channel, setChannel] = useState<ManualChannel>("QUICK_SALE");
  const [deliveryArea, setDeliveryArea] =
    useState<ManualDeliveryArea>("INSIDE_DHAKA");
  const [initialStatus, setInitialStatus] = useState<"NEW" | "CONFIRMED">(
    "NEW",
  );
  const [overrideAdvanceCheck, setOverrideAdvanceCheck] = useState(false);
  const [overrideAdvanceReason, setOverrideAdvanceReason] = useState("");

  // Customer fields
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [customerAddress, setCustomerAddress] = useState("");

  // Line items, bundles, free testers
  const [items, setItems] = useState<LineDraft[]>(() =>
    defaultVariantId
      ? [{ key: "line-1", variantId: defaultVariantId, quantity: 1 }]
      : [],
  );
  const [bundles, setBundles] = useState<BundleDraft[]>([]);
  const [freeTesters, setFreeTesters] = useState<LineDraft[]>([]);

  // Optional discount
  const [discountMode, setDiscountMode] = useState<DiscountMode>("NONE");
  const [discountValue, setDiscountValue] = useState("0");

  // Payment
  const [paymentMode, setPaymentMode] = useState<PaymentOptionMode>("PAID");
  const [paymentMethod, setPaymentMethod] = useState<
    "CASH" | "BKASH" | "NAGAD"
  >("CASH");
  const [paymentPurpose, setPaymentPurpose] = useState<
    "ORDER_PAYMENT" | "ADVANCE_DELIVERY"
  >("ORDER_PAYMENT");
  const [paymentAmountInput, setPaymentAmountInput] = useState("");
  const [partnerId, setPartnerId] = useState(availablePartners[0]?.id ?? "");
  const [senderNumber, setSenderNumber] = useState("");
  const [transactionId, setTransactionId] = useState("");
  const [paymentNotes, setPaymentNotes] = useState("");

  // Notes
  const [customerNote, setCustomerNote] = useState("");
  const [adminNote, setAdminNote] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const lockRef = useRef(false);
  const idempotencyRef = useRef<{ fingerprint: string; key: string } | null>(
    null,
  );
  const nextKeyCounterRef = useRef(2);

  const isQuickSale = channel === "QUICK_SALE";

  const handleChannelChange = (nextChannel: ManualChannel) => {
    setChannel(nextChannel);
    setError(null);
    if (nextChannel === "QUICK_SALE") {
      if (paymentMode === "NONE" || paymentMode === "PENDING_VERIFICATION") {
        setPaymentMode("PAID");
      }
    } else if (paymentMode === "DUE_FROM_CUSTOMER") {
      setPaymentMode("NONE");
    }
  };

  // Display-only preview totals (server always recomputes authoritatively)
  const preview = useMemo(() => {
    let itemsSubtotal = 0;
    let qualifying15mlCount = 0;
    let paidBottles = 0;
    let paidTesters = 0;

    for (const line of items) {
      const v = variantsById.get(line.variantId);
      if (!v || line.quantity < 1) continue;
      itemsSubtotal += v.priceBdt * line.quantity;
      if (v.sizeType === "TESTER_1_5ML") {
        paidTesters += line.quantity;
      } else {
        paidBottles += line.quantity;
        if (v.sizeType === "BOTTLE_15ML") {
          qualifying15mlCount += line.quantity;
        }
      }
    }

    for (const bundle of bundles) {
      itemsSubtotal +=
        bundle.bundleType === "PICK_3_15ML"
          ? storeSettings.bundle3x15mlPriceBdt
          : storeSettings.bundle3x30mlPriceBdt;
      paidBottles += 3;
      if (
        bundle.bundleType === "PICK_3_15ML" &&
        storeSettings.freeTesterAppliesToBundle
      ) {
        qualifying15mlCount += 3;
      }
    }

    const eligibleFreeTesters =
      storeSettings.freeTesterOn3x15mlEnabled &&
      storeSettings.freeTesterEvery15mlCount > 0
        ? Math.floor(
            qualifying15mlCount / storeSettings.freeTesterEvery15mlCount,
          )
        : 0;

    const requestedFreeTesters = freeTesters.reduce(
      (sum, t) => sum + t.quantity,
      0,
    );

    const parsedDiscount = Math.max(
      0,
      Number.parseInt(discountValue || "0", 10) || 0,
    );
    let discountBdt = 0;
    if (discountMode === "FIXED") {
      discountBdt = Math.min(itemsSubtotal, parsedDiscount);
    } else if (discountMode === "PERCENT") {
      const pct = Math.min(100, parsedDiscount);
      discountBdt = Math.floor((itemsSubtotal * pct) / 100);
    }

    const deliveryBdt = isQuickSale
      ? 0
      : deliveryArea === "INSIDE_DHAKA"
        ? storeSettings.deliveryInsideDhakaBdt
        : storeSettings.deliveryOutsideDhakaBdt;

    const advanceRequiredBdt =
      !isQuickSale &&
      deliveryArea === "OUTSIDE_DHAKA" &&
      storeSettings.requireAdvanceOutsideDhaka
        ? deliveryBdt
        : 0;

    const totalBdt = Math.max(0, itemsSubtotal - discountBdt + deliveryBdt);

    const standaloneTesterWarning =
      !isQuickSale &&
      paidBottles === 0 &&
      paidTesters > 0 &&
      paidTesters < storeSettings.minStandaloneTesters;

    return {
      itemsSubtotal,
      discountBdt,
      deliveryBdt,
      advanceRequiredBdt,
      totalBdt,
      eligibleFreeTesters,
      requestedFreeTesters,
      standaloneTesterWarning,
    };
  }, [
    bundles,
    deliveryArea,
    discountMode,
    discountValue,
    freeTesters,
    isQuickSale,
    items,
    storeSettings,
    variantsById,
  ]);

  const addItemRow = () => {
    if (!defaultVariantId) return;
    const key = `line-${nextKeyCounterRef.current++}`;
    setItems((prev) => [
      ...prev,
      { key, variantId: defaultVariantId, quantity: 1 },
    ]);
  };

  const addBundleRow = (bundleType: AdminBundleType) => {
    const pool =
      bundleType === "PICK_3_15ML" ? bottle15Variants : bottle30Variants;
    const pick =
      pool.find((v) => v.availableStock > 0)?.variantId ??
      pool[0]?.variantId ??
      "";
    if (!pick) return;
    const key = `bundle-${nextKeyCounterRef.current++}`;
    setBundles((prev) => [
      ...prev,
      { key, bundleType, slotVariantIds: [pick, pick, pick] },
    ]);
  };

  const addFreeTesterRow = () => {
    const pick =
      testerVariants.find((v) => v.availableStock > 0)?.variantId ??
      testerVariants[0]?.variantId ??
      "";
    if (!pick) return;
    const key = `tester-${nextKeyCounterRef.current++}`;
    setFreeTesters((prev) => [
      ...prev,
      { key, variantId: pick, quantity: 1 },
    ]);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (lockRef.current) return;

    const validItems = items
      .filter((l) => l.variantId && l.quantity >= 1)
      .map((l) => ({ variantId: l.variantId, quantity: l.quantity }));

    const validBundles = bundles.map((b) => {
      const counts = new Map<string, number>();
      for (const vid of b.slotVariantIds) {
        counts.set(vid, (counts.get(vid) ?? 0) + 1);
      }
      return {
        bundleType: b.bundleType,
        items: Array.from(counts.entries()).map(([variantId, quantity]) => ({
          variantId,
          quantity,
        })),
      };
    });

    const validFreeTesters = freeTesters
      .filter((t) => t.variantId && t.quantity >= 1)
      .map((t) => ({ variantId: t.variantId, quantity: t.quantity }));

    if (validItems.length === 0 && validBundles.length === 0) {
      setError("Add at least one perfume or Pick any 3 bundle.");
      return;
    }

    const trimmedName = customerName.trim();
    const trimmedPhone = customerPhone.trim();
    const trimmedAddress = customerAddress.trim();

    if (isQuickSale) {
      if (paymentMode === "DUE_FROM_CUSTOMER") {
        if (trimmedName.length < 2 || !trimmedPhone) {
          setError("Due quick sales require customer name and phone.");
          return;
        }
      } else if ((trimmedName && !trimmedPhone) || (!trimmedName && trimmedPhone)) {
        setError(
          "Provide both customer name and phone, or leave both blank for an anonymous paid quick sale.",
        );
        return;
      }
    } else {
      if (
        trimmedName.length < 2 ||
        !trimmedPhone ||
        trimmedAddress.length < 5
      ) {
        setError(
          "Delivery orders require customer name, BD phone, and full shipping address.",
        );
        return;
      }
    }

    if (paymentMode === "PAID" && !partnerId) {
      setError("Select which partner received this payment.");
      return;
    }

    const parsedDiscount = Math.max(
      0,
      Number.parseInt(discountValue || "0", 10) || 0,
    );
    const parsedPaymentAmount = paymentAmountInput.trim()
      ? Number.parseInt(paymentAmountInput.trim(), 10)
      : undefined;

    const payload: Record<string, unknown> = {
      channel,
      deliveryArea: isQuickSale ? "IN_PERSON" : deliveryArea,
      items: validItems,
      bundles: validBundles,
      freeTesters: validFreeTesters,
      ...(trimmedName && trimmedPhone
        ? {
            customer: {
              name: trimmedName,
              phone: trimmedPhone,
              ...(trimmedAddress ? { address: trimmedAddress } : {}),
            },
          }
        : {}),
      ...(discountMode !== "NONE" && parsedDiscount > 0
        ? { discount: { type: discountMode, value: parsedDiscount } }
        : {}),
      ...(!isQuickSale ? { initialStatus } : {}),
      ...(!isQuickSale && initialStatus === "CONFIRMED" && overrideAdvanceCheck
        ? {
            overrideAdvanceCheck: true,
            overrideAdvanceReason: overrideAdvanceReason.trim(),
          }
        : {}),
      ...(paymentMode !== "NONE"
        ? {
            payment: {
              mode: paymentMode,
              method: paymentMethod,
              purpose: isQuickSale ? "ORDER_PAYMENT" : paymentPurpose,
              ...(parsedPaymentAmount && parsedPaymentAmount > 0
                ? { amountBdt: parsedPaymentAmount }
                : {}),
              ...(paymentMode === "PAID"
                ? { receivedByPartnerId: partnerId }
                : {}),
              ...(senderNumber.trim()
                ? { senderNumber: senderNumber.trim() }
                : {}),
              ...(transactionId.trim()
                ? { transactionId: transactionId.trim() }
                : {}),
              ...(paymentNotes.trim() ? { notes: paymentNotes.trim() } : {}),
            },
          }
        : {}),
      ...(customerNote.trim() ? { customerNote: customerNote.trim() } : {}),
      ...(adminNote.trim() ? { adminNote: adminNote.trim() } : {}),
    };

    const fingerprint = JSON.stringify(payload);
    let idempotencyKey: string;
    if (idempotencyRef.current?.fingerprint === fingerprint) {
      idempotencyKey = idempotencyRef.current.key;
    } else {
      idempotencyKey = generateClientIdempotencyKey();
      idempotencyRef.current = { fingerprint, key: idempotencyKey };
    }

    lockRef.current = true;
    setSubmitting(true);
    setError(null);

    try {
      const res = await fetch("/api/admin/orders", {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": idempotencyKey,
        },
        body: JSON.stringify(payload),
      });

      const body = (await res.json().catch(() => null)) as {
        order?: AdminOrderDetail;
        stockAvailabilityChanged?: boolean;
        error?: string;
        details?: {
          formErrors?: string[];
          fieldErrors?: Record<string, string[] | undefined>;
        };
      } | null;

      if (!res.ok || !body?.order) {
        const firstFieldErr = body?.details?.fieldErrors
          ? Object.values(body.details.fieldErrors).flat().find(Boolean)
          : undefined;
        const firstFormErr = body?.details?.formErrors?.[0];
        throw new Error(
          firstFieldErr ??
            firstFormErr ??
            body?.error ??
            "Could not create order.",
        );
      }

      idempotencyRef.current = null;
      if (body.stockAvailabilityChanged) {
        void triggerPublicProductsRevalidate().catch(() => {});
      }
      router.push(`/admin/orders/${body.order.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create order.");
    } finally {
      lockRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <>
      <AdminPageHeader
        actions={
          <Link className="gd-secondary" href="/admin/orders">
            <ArrowLeft aria-hidden="true" />
            Back to Orders
          </Link>
        }
        description="Record an in-person quick sale (cash, bKash/Nagad, or due) or enter a manual WhatsApp/Messenger delivery order."
        title="New Order / Quick Sale"
      />

      <form className="gd-form-stack" onSubmit={handleSubmit}>
        {error ? (
          <div
            className="flex items-start gap-2 rounded-xl border p-3.5 text-xs font-semibold"
            role="alert"
            style={{
              borderColor: "var(--gd-coral)",
              color: "var(--gd-coral)",
              background: "color-mix(in srgb, var(--gd-coral) 10%, transparent)",
            }}
          >
            <AlertTriangle aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            <span>{error}</span>
          </div>
        ) : null}

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          {/* LEFT 2/3 */}
          <div className="flex flex-col gap-4 lg:col-span-2">
            {/* Channel & Delivery Area */}
            <section className="gd-panel">
              <div className="gd-panel-head">
                <div>
                  <h2>1. Order Type &amp; Customer</h2>
                  <p>
                    {isQuickSale
                      ? "In-person quick sales complete immediately and deduct batch stock FIFO."
                      : "Manual delivery orders reserve stock until dispatched to Pathao."}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="flex flex-col gap-1">
                  <Label htmlFor="new-channel">Channel *</Label>
                  <select
                    className="gd-filter w-full"
                    id="new-channel"
                    onChange={(e) =>
                      handleChannelChange(e.target.value as ManualChannel)
                    }
                    style={{ minBlockSize: "40px", paddingInline: "10px" }}
                    value={channel}
                  >
                    <option value="QUICK_SALE">Quick Sale (In-person)</option>
                    <option value="WHATSAPP">WhatsApp Delivery</option>
                    <option value="MESSENGER">Messenger Delivery</option>
                    <option value="OTHER_SOCIAL">Other Social Delivery</option>
                  </select>
                </div>

                {!isQuickSale ? (
                  <div className="flex flex-col gap-1">
                    <Label htmlFor="new-area">Delivery area *</Label>
                    <select
                      className="gd-filter w-full"
                      id="new-area"
                      onChange={(e) =>
                        setDeliveryArea(e.target.value as ManualDeliveryArea)
                      }
                      style={{ minBlockSize: "40px", paddingInline: "10px" }}
                      value={deliveryArea}
                    >
                      <option value="INSIDE_DHAKA">
                        Inside Dhaka ({formatAdminBdt(storeSettings.deliveryInsideDhakaBdt)})
                      </option>
                      <option value="OUTSIDE_DHAKA">
                        Outside Dhaka ({formatAdminBdt(storeSettings.deliveryOutsideDhakaBdt)})
                      </option>
                    </select>
                  </div>
                ) : (
                  <div className="flex flex-col gap-1">
                    <Label>Delivery area</Label>
                    <div
                      className="flex items-center rounded-xl border px-3 text-xs font-semibold"
                      style={{
                        minBlockSize: "40px",
                        borderColor: "var(--gd-line)",
                        background: "var(--gd-inner)",
                      }}
                    >
                      In-person handover (৳0 delivery)
                    </div>
                  </div>
                )}
              </div>

              <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="flex flex-col gap-1">
                  <Label htmlFor="new-cust-name">
                    Customer name{" "}
                    {!isQuickSale || paymentMode === "DUE_FROM_CUSTOMER"
                      ? "*"
                      : "(optional for paid quick sale)"}
                  </Label>
                  <Input
                    id="new-cust-name"
                    maxLength={100}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="Customer full name"
                    required={!isQuickSale || paymentMode === "DUE_FROM_CUSTOMER"}
                    value={customerName}
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <Label htmlFor="new-cust-phone">
                    BD Phone{" "}
                    {!isQuickSale || paymentMode === "DUE_FROM_CUSTOMER"
                      ? "*"
                      : "(optional)"}
                  </Label>
                  <Input
                    id="new-cust-phone"
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    placeholder="01712-345678"
                    required={!isQuickSale || paymentMode === "DUE_FROM_CUSTOMER"}
                    type="tel"
                    value={customerPhone}
                  />
                </div>
              </div>

              {!isQuickSale ? (
                <div className="mt-3 flex flex-col gap-1">
                  <Label htmlFor="new-cust-address">Shipping address *</Label>
                  <Textarea
                    id="new-cust-address"
                    maxLength={300}
                    onChange={(e) => setCustomerAddress(e.target.value)}
                    placeholder="House, road, area/thana, district"
                    required
                    rows={2}
                    value={customerAddress}
                  />
                </div>
              ) : null}
            </section>

            {/* Items, Bundles & Free Testers */}
            <section className="gd-panel">
              <div className="gd-panel-head">
                <div>
                  <h2>2. Perfumes, Bundles &amp; Free Testers</h2>
                  <p>
                    Live prices and available stock loaded from active catalog.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    className="gd-secondary"
                    disabled={variants.length === 0}
                    onClick={addItemRow}
                    type="button"
                  >
                    <Plus aria-hidden="true" />
                    Add item
                  </button>
                  {bottle15Variants.length > 0 ? (
                    <button
                      className="gd-secondary"
                      onClick={() => addBundleRow("PICK_3_15ML")}
                      type="button"
                    >
                      <PackagePlus aria-hidden="true" />
                      Pick 3 (15 ml)
                    </button>
                  ) : null}
                  {bottle30Variants.length > 0 ? (
                    <button
                      className="gd-secondary"
                      onClick={() => addBundleRow("PICK_3_30ML")}
                      type="button"
                    >
                      <PackagePlus aria-hidden="true" />
                      Pick 3 (30 ml)
                    </button>
                  ) : null}
                </div>
              </div>

              {variants.length === 0 ? (
                <p className="text-xs" style={{ color: "var(--gd-muted)" }}>
                  No active perfume variants found. Add products and fill stock
                  batches first.
                </p>
              ) : (
                <div className="flex flex-col gap-3">
                  {/* Standard lines */}
                  {items.map((line) => (
                    <div
                      className="grid grid-cols-1 items-end gap-2 rounded-xl border p-3 sm:grid-cols-[1fr_96px_auto]"
                      key={line.key}
                      style={{
                        borderColor: "var(--gd-line)",
                        background: "var(--gd-inner)",
                      }}
                    >
                      <div className="flex flex-col gap-1">
                        <Label htmlFor={`item-v-${line.key}`}>Perfume &amp; size</Label>
                        <select
                          className="gd-filter w-full"
                          id={`item-v-${line.key}`}
                          onChange={(e) =>
                            setItems((prev) =>
                              prev.map((row) =>
                                row.key === line.key
                                  ? { ...row, variantId: e.target.value }
                                  : row,
                              ),
                            )
                          }
                          style={{ minBlockSize: "40px", paddingInline: "10px" }}
                          value={line.variantId}
                        >
                          {variants.map((v) => (
                            <option key={v.variantId} value={v.variantId}>
                              {v.productName} · {v.sizeLabel} ({formatAdminBdt(v.priceBdt)} · avail {v.availableStock})
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="flex flex-col gap-1">
                        <Label htmlFor={`item-q-${line.key}`}>Qty</Label>
                        <Input
                          id={`item-q-${line.key}`}
                          max={20}
                          min={1}
                          onChange={(e) =>
                            setItems((prev) =>
                              prev.map((row) =>
                                row.key === line.key
                                  ? {
                                      ...row,
                                      quantity: Math.min(
                                        20,
                                        Math.max(
                                          1,
                                          Number.parseInt(
                                            e.target.value || "1",
                                            10,
                                          ) || 1,
                                        ),
                                      ),
                                    }
                                  : row,
                              ),
                            )
                          }
                          type="number"
                          value={line.quantity}
                        />
                      </div>

                      <button
                        aria-label="Remove item row"
                        className="gd-icon-button"
                        onClick={() =>
                          setItems((prev) =>
                            prev.filter((row) => row.key !== line.key),
                          )
                        }
                        type="button"
                      >
                        <Trash2 aria-hidden="true" />
                      </button>
                    </div>
                  ))}

                  {/* Bundles */}
                  {bundles.map((bundle) => {
                    const pool =
                      bundle.bundleType === "PICK_3_15ML"
                        ? bottle15Variants
                        : bottle30Variants;
                    const price =
                      bundle.bundleType === "PICK_3_15ML"
                        ? storeSettings.bundle3x15mlPriceBdt
                        : storeSettings.bundle3x30mlPriceBdt;
                    return (
                      <div
                        className="flex flex-col gap-2.5 rounded-xl border p-3"
                        key={bundle.key}
                        style={{
                          borderColor: "var(--gd-rim)",
                          background: "var(--gd-inner)",
                        }}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold">
                            {bundle.bundleType === "PICK_3_15ML"
                              ? "Pick any 3 (15 ml)"
                              : "Pick any 3 (30 ml)"}{" "}
                            · {formatAdminBdt(price)}
                          </span>
                          <button
                            aria-label="Remove bundle"
                            className="gd-icon-button"
                            onClick={() =>
                              setBundles((prev) =>
                                prev.filter((b) => b.key !== bundle.key),
                              )
                            }
                            type="button"
                          >
                            <Trash2 aria-hidden="true" />
                          </button>
                        </div>
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                          {([0, 1, 2] as const).map((slotIdx) => (
                            <select
                              aria-label={`Bundle bottle ${slotIdx + 1}`}
                              className="gd-filter w-full"
                              key={slotIdx}
                              onChange={(e) =>
                                setBundles((prev) =>
                                  prev.map((b) => {
                                    if (b.key !== bundle.key) return b;
                                    const nextSlots: [string, string, string] = [
                                      ...b.slotVariantIds,
                                    ];
                                    nextSlots[slotIdx] = e.target.value;
                                    return { ...b, slotVariantIds: nextSlots };
                                  }),
                                )
                              }
                              style={{
                                minBlockSize: "38px",
                                paddingInline: "8px",
                              }}
                              value={bundle.slotVariantIds[slotIdx]}
                            >
                              {pool.map((v) => (
                                <option key={v.variantId} value={v.variantId}>
                                  {v.productName} (avail {v.availableStock})
                                </option>
                              ))}
                            </select>
                          ))}
                        </div>
                      </div>
                    );
                  })}

                  {/* Free Testers */}
                  {preview.eligibleFreeTesters > 0 &&
                  testerVariants.length > 0 ? (
                    <div
                      className="flex flex-col gap-2.5 rounded-xl border p-3"
                      style={{
                        borderColor: "var(--gd-teal)",
                        background:
                          "color-mix(in srgb, var(--gd-teal) 8%, transparent)",
                      }}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold">
                          <Gift
                            aria-hidden="true"
                            className="size-4"
                            style={{ color: "var(--gd-teal)" }}
                          />
                          Eligible for {preview.eligibleFreeTesters} free 1.5 ml{" "}
                          {preview.eligibleFreeTesters === 1
                            ? "tester"
                            : "testers"}{" "}
                          (selected: {preview.requestedFreeTesters})
                        </span>
                        {preview.requestedFreeTesters <
                        preview.eligibleFreeTesters ? (
                          <button
                            className="gd-secondary"
                            onClick={addFreeTesterRow}
                            style={{ minBlockSize: "32px", padding: "4px 10px" }}
                            type="button"
                          >
                            <Plus aria-hidden="true" />
                            Add free tester
                          </button>
                        ) : null}
                      </div>

                      {freeTesters.map((ft) => (
                        <div
                          className="grid grid-cols-1 items-center gap-2 sm:grid-cols-[1fr_84px_auto]"
                          key={ft.key}
                        >
                          <select
                            aria-label="Free tester scent"
                            className="gd-filter w-full"
                            onChange={(e) =>
                              setFreeTesters((prev) =>
                                prev.map((row) =>
                                  row.key === ft.key
                                    ? { ...row, variantId: e.target.value }
                                    : row,
                                ),
                              )
                            }
                            style={{
                              minBlockSize: "38px",
                              paddingInline: "8px",
                            }}
                            value={ft.variantId}
                          >
                            {testerVariants.map((v) => (
                              <option key={v.variantId} value={v.variantId}>
                                {v.productName} · {v.sizeLabel} (avail{" "}
                                {v.availableStock})
                              </option>
                            ))}
                          </select>

                          <Input
                            aria-label="Free tester quantity"
                            max={preview.eligibleFreeTesters}
                            min={1}
                            onChange={(e) =>
                              setFreeTesters((prev) =>
                                prev.map((row) =>
                                  row.key === ft.key
                                    ? {
                                        ...row,
                                        quantity: Math.max(
                                          1,
                                          Number.parseInt(
                                            e.target.value || "1",
                                            10,
                                          ) || 1,
                                        ),
                                      }
                                    : row,
                                ),
                              )
                            }
                            type="number"
                            value={ft.quantity}
                          />

                          <button
                            aria-label="Remove free tester"
                            className="gd-icon-button"
                            onClick={() =>
                              setFreeTesters((prev) =>
                                prev.filter((row) => row.key !== ft.key),
                              )
                            }
                            type="button"
                          >
                            <Trash2 aria-hidden="true" />
                          </button>
                        </div>
                      ))}
                    </div>
                  ) : null}

                  {preview.standaloneTesterWarning ? (
                    <p
                      className="text-xs font-semibold"
                      style={{ color: "var(--gd-ochre)" }}
                    >
                      Delivery orders with only testers require at least{" "}
                      {storeSettings.minStandaloneTesters} testers (quick sales
                      allow fewer).
                    </p>
                  ) : null}
                </div>
              )}
            </section>

            {/* Payment & Notes */}
            <section className="gd-panel">
              <div className="gd-panel-head">
                <div>
                  <h2>3. Payment &amp; Notes</h2>
                  <p>Record partner attribution so the Phase 2 ledger stays accurate.</p>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="flex flex-col gap-1">
                  <Label htmlFor="new-pay-mode">Payment status</Label>
                  <select
                    className="gd-filter w-full"
                    id="new-pay-mode"
                    onChange={(e) =>
                      setPaymentMode(e.target.value as PaymentOptionMode)
                    }
                    style={{ minBlockSize: "40px", paddingInline: "10px" }}
                    value={paymentMode}
                  >
                    {isQuickSale ? (
                      <>
                        <option value="PAID">Paid now</option>
                        <option value="DUE_FROM_CUSTOMER">
                          Unpaid (Due from customer)
                        </option>
                      </>
                    ) : (
                      <>
                        <option value="NONE">Cash on Delivery (no upfront)</option>
                        <option value="PAID">Already verified payment</option>
                        <option value="PENDING_VERIFICATION">
                          bKash / Nagad pending verification
                        </option>
                      </>
                    )}
                  </select>
                </div>

                {paymentMode !== "NONE" ? (
                  <div className="flex flex-col gap-1">
                    <Label htmlFor="new-pay-method">Payment method</Label>
                    <select
                      className="gd-filter w-full"
                      id="new-pay-method"
                      onChange={(e) =>
                        setPaymentMethod(
                          e.target.value as "CASH" | "BKASH" | "NAGAD",
                        )
                      }
                      style={{ minBlockSize: "40px", paddingInline: "10px" }}
                      value={paymentMethod}
                    >
                      {paymentMode !== "PENDING_VERIFICATION" ? (
                        <option value="CASH">Cash</option>
                      ) : null}
                      <option value="BKASH">bKash</option>
                      <option value="NAGAD">Nagad</option>
                    </select>
                  </div>
                ) : null}
              </div>

              {paymentMode === "PAID" ? (
                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="flex flex-col gap-1">
                    <Label htmlFor="new-pay-partner">
                      Received by partner *
                    </Label>
                    <select
                      className="gd-filter w-full"
                      id="new-pay-partner"
                      onChange={(e) => setPartnerId(e.target.value)}
                      required
                      style={{ minBlockSize: "40px", paddingInline: "10px" }}
                      value={partnerId}
                    >
                      <option value="">Select partner…</option>
                      {availablePartners.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  {!isQuickSale ? (
                    <div className="flex flex-col gap-1">
                      <Label htmlFor="new-pay-purpose">Purpose</Label>
                      <select
                        className="gd-filter w-full"
                        id="new-pay-purpose"
                        onChange={(e) =>
                          setPaymentPurpose(
                            e.target.value as
                              | "ORDER_PAYMENT"
                              | "ADVANCE_DELIVERY",
                          )
                        }
                        style={{ minBlockSize: "40px", paddingInline: "10px" }}
                        value={paymentPurpose}
                      >
                        <option value="ORDER_PAYMENT">Full / order payment</option>
                        <option value="ADVANCE_DELIVERY">
                          Advance delivery ({formatAdminBdt(preview.deliveryBdt)})
                        </option>
                      </select>
                    </div>
                  ) : null}
                </div>
              ) : null}

              {paymentMode !== "NONE" ? (
                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="flex flex-col gap-1">
                    <Label htmlFor="new-pay-amount">
                      Amount (৳, blank = auto)
                    </Label>
                    <Input
                      id="new-pay-amount"
                      min={1}
                      onChange={(e) => setPaymentAmountInput(e.target.value)}
                      placeholder={String(
                        !isQuickSale && paymentPurpose === "ADVANCE_DELIVERY"
                          ? preview.deliveryBdt
                          : preview.totalBdt,
                      )}
                      type="number"
                      value={paymentAmountInput}
                    />
                  </div>
                  {paymentMethod !== "CASH" ? (
                    <>
                      <div className="flex flex-col gap-1">
                        <Label htmlFor="new-pay-sender">Sender number</Label>
                        <Input
                          id="new-pay-sender"
                          onChange={(e) => setSenderNumber(e.target.value)}
                          placeholder="01712345678"
                          value={senderNumber}
                        />
                      </div>
                      <div className="flex flex-col gap-1">
                        <Label htmlFor="new-pay-tx">
                          TrxID{" "}
                          {paymentMode === "PENDING_VERIFICATION" ? "*" : ""}
                        </Label>
                        <Input
                          id="new-pay-tx"
                          maxLength={24}
                          onChange={(e) => setTransactionId(e.target.value)}
                          placeholder="BL72X9K4MQ"
                          required={paymentMode === "PENDING_VERIFICATION"}
                          value={transactionId}
                        />
                      </div>
                    </>
                  ) : null}
                </div>
              ) : null}

              {!isQuickSale ? (
                <div
                  className="mt-4 flex flex-col gap-2.5 border-t pt-4"
                  style={{ borderColor: "var(--gd-line)" }}
                >
                  <div className="flex items-center gap-2">
                    <Checkbox
                      checked={initialStatus === "CONFIRMED"}
                      id="new-confirm-now"
                      onCheckedChange={(v) =>
                        setInitialStatus(v === true ? "CONFIRMED" : "NEW")
                      }
                    />
                    <Label className="text-xs" htmlFor="new-confirm-now">
                      Confirm order immediately (starts in CONFIRMED instead of
                      NEW)
                    </Label>
                  </div>

                  {initialStatus === "CONFIRMED" &&
                  preview.advanceRequiredBdt > 0 &&
                  paymentMode !== "PAID" ? (
                    <div className="flex flex-col gap-2 pl-6">
                      <div className="flex items-center gap-2">
                        <Checkbox
                          checked={overrideAdvanceCheck}
                          id="new-override-adv"
                          onCheckedChange={(v) =>
                            setOverrideAdvanceCheck(v === true)
                          }
                        />
                        <Label className="text-xs" htmlFor="new-override-adv">
                          Override Outside Dhaka advance check (audited)
                        </Label>
                      </div>
                      {overrideAdvanceCheck ? (
                        <Input
                          maxLength={300}
                          onChange={(e) =>
                            setOverrideAdvanceReason(e.target.value)
                          }
                          placeholder="Required reason for advance override"
                          required
                          value={overrideAdvanceReason}
                        />
                      ) : null}
                    </div>
                  ) : null}
                </div>
              ) : null}

              <div
                className="mt-4 grid grid-cols-1 gap-3 border-t pt-4 sm:grid-cols-2"
                style={{ borderColor: "var(--gd-line)" }}
              >
                <div className="flex flex-col gap-1">
                  <Label htmlFor="new-cust-note">Customer note (optional)</Label>
                  <Input
                    id="new-cust-note"
                    maxLength={300}
                    onChange={(e) => setCustomerNote(e.target.value)}
                    placeholder="Delivery or gift note"
                    value={customerNote}
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <Label htmlFor="new-admin-note">
                    Internal admin note (optional)
                  </Label>
                  <Input
                    id="new-admin-note"
                    maxLength={500}
                    onChange={(e) => setAdminNote(e.target.value)}
                    placeholder="Owner-only note"
                    value={adminNote}
                  />
                </div>
                {paymentMode !== "NONE" ? (
                  <div className="flex flex-col gap-1 sm:col-span-2">
                    <Label htmlFor="new-pay-notes">
                      Payment note (optional)
                    </Label>
                    <Input
                      id="new-pay-notes"
                      maxLength={300}
                      onChange={(e) => setPaymentNotes(e.target.value)}
                      placeholder="Optional payment note"
                      value={paymentNotes}
                    />
                  </div>
                ) : null}
              </div>
            </section>
          </div>

          {/* RIGHT 1/3: Discount & Live Preview Summary */}
          <div className="flex flex-col gap-4">
            <section className="gd-panel">
              <div className="gd-panel-head">
                <div>
                  <h2>Discount &amp; Summary</h2>
                  <p>Display preview — server computes authoritative totals.</p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="flex flex-col gap-1">
                  <Label htmlFor="new-disc-type">Discount</Label>
                  <select
                    className="gd-filter w-full"
                    id="new-disc-type"
                    onChange={(e) =>
                      setDiscountMode(e.target.value as DiscountMode)
                    }
                    style={{ minBlockSize: "40px", paddingInline: "10px" }}
                    value={discountMode}
                  >
                    <option value="NONE">None</option>
                    <option value="FIXED">Fixed (৳)</option>
                    <option value="PERCENT">Percent (%)</option>
                  </select>
                </div>

                {discountMode !== "NONE" ? (
                  <div className="flex flex-col gap-1">
                    <Label htmlFor="new-disc-val">
                      {discountMode === "PERCENT" ? "Percent (0–100)" : "Amount (৳)"}
                    </Label>
                    <Input
                      className="[appearance:textfield] [-moz-appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                      id="new-disc-val"
                      max={discountMode === "PERCENT" ? 100 : preview.itemsSubtotal}
                      min={0}
                      onChange={(e) => setDiscountValue(e.target.value)}
                      onWheel={(e) => e.currentTarget.blur()}
                      type="number"
                      value={discountValue}
                    />
                  </div>
                ) : null}
              </div>

              <div
                className="mt-4 flex flex-col gap-2 border-t pt-4 text-xs"
                style={{ borderColor: "var(--gd-line)" }}
              >
                <div className="flex justify-between">
                  <span style={{ color: "var(--gd-muted)" }}>Items subtotal</span>
                  <span className="font-semibold tabular-nums">
                    {formatAdminBdt(preview.itemsSubtotal)}
                  </span>
                </div>
                {preview.discountBdt > 0 ? (
                  <div className="flex justify-between">
                    <span style={{ color: "var(--gd-muted)" }}>
                      Discount{" "}
                      {discountMode === "PERCENT" ? "(rounded down)" : ""}
                    </span>
                    <span
                      className="font-semibold tabular-nums"
                      style={{ color: "var(--gd-teal)" }}
                    >
                      -{formatAdminBdt(preview.discountBdt)}
                    </span>
                  </div>
                ) : null}
                <div className="flex justify-between">
                  <span style={{ color: "var(--gd-muted)" }}>Delivery</span>
                  <span className="font-semibold tabular-nums">
                    {formatAdminBdt(preview.deliveryBdt)}
                  </span>
                </div>
                <div
                  className="flex justify-between border-t pt-2.5 text-sm font-bold"
                  style={{ borderColor: "var(--gd-line)" }}
                >
                  <span>Estimated Total</span>
                  <span className="tabular-nums">
                    {formatAdminBdt(preview.totalBdt)}
                  </span>
                </div>
              </div>

              <button
                className="gd-primary mt-5 w-full"
                disabled={submitting || variants.length === 0}
                type="submit"
              >
                {submitting ? (
                  <Loader2 aria-hidden="true" className="animate-spin" />
                ) : (
                  <ShoppingBag aria-hidden="true" />
                )}
                {submitting
                  ? "Creating…"
                  : isQuickSale
                    ? `Complete Quick Sale · ${formatAdminBdt(preview.totalBdt)}`
                    : `Create Order · ${formatAdminBdt(preview.totalBdt)}`}
              </button>
            </section>
          </div>
        </div>
      </form>
    </>
  );
}
