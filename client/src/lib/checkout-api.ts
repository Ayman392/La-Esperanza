import { normalizeBangladeshPhone } from "@/lib/bd-districts";
import {
  buildNormalizedPaymentPayload,
  type CheckoutPaymentState,
  type NormalizedPaymentPayload,
  type PaymentMethodId,
  type PaymentTiming,
  type WalletProvider,
} from "@/lib/checkout-payment";
import {
  parsePublicCheckoutSettingsPayload,
  type LoadedPublicCheckoutSettings,
} from "@/lib/public-checkout-settings";
import type { BagBundleEntry, BagBundleType, BagEntry } from "@/lib/shop-bag";

const LAST_ORDER_STORAGE_KEY = "la-esperanza:last-order-confirmation:v1";
const IDEMPOTENCY_STORAGE_KEY = "la-esperanza:checkout-idempotency:v1";
const SUBMIT_TIMEOUT_MS = 20_000;

export type CheckoutDeliveryArea = "INSIDE_DHAKA" | "OUTSIDE_DHAKA";

export interface CheckoutShippingInput {
  firstName: string;
  lastName: string;
  phone: string;
  email: string;
  address: string;
  district: string;
  thana: string;
  postCode: string;
  customerNote: string;
}

export interface PublicOrderBundlePayload {
  bundleType: BagBundleType;
  items: Array<{
    variantId: string;
    quantity: number;
  }>;
}

/**
 * Strictly aligned with server/src/orders/order-schemas.ts (publicCreateOrderSchema).
 * Contains zero client-computed prices, totals, delivery fees, or discounts.
 */
export interface PublicCreateOrderPayload {
  shipping: {
    firstName: string;
    lastName: string;
    phone: string;
    email?: string;
    address: string;
    district: string;
    thana: string;
    postCode?: string;
  };
  deliveryArea: CheckoutDeliveryArea;
  items: Array<{
    variantId: string;
    quantity: number;
  }>;
  bundles: PublicOrderBundlePayload[];
  freeTesters: Array<{
    variantId: string;
    quantity: number;
  }>;
  payment: NormalizedPaymentPayload;
  customerNote?: string;
}

/**
 * Safe confirmation shape returned by POST /api/orders.
 * Contains zero internal IDs, product costs, or stock counts.
 */
export interface PublicOrderConfirmationOrder {
  orderNumber: string;
  status: string;
  createdAt: string;
  deliveryArea: CheckoutDeliveryArea;
  shipping: {
    name: string;
    phone: string;
    address: string;
  };
  bundles: Array<{
    bundleType: "PICK_3_15ML" | "PICK_3_30ML";
    bundleTitle: string;
    bundlePriceBdt: number;
    items: Array<{
      productName: string;
      sizeLabel: string;
      quantity: number;
    }>;
  }>;
  items: Array<{
    itemType: "STANDARD" | "FREE_TESTER";
    productName: string;
    sizeLabel: string;
    quantity: number;
    unitPriceBdt: number;
    lineTotalBdt: number;
  }>;
  pricing: {
    itemsSubtotalBdt: number;
    discountBdt: number;
    deliveryChargeBdt: number;
    totalBdt: number;
    advanceRequiredBdt: number;
    amountDueNowBdt: number;
    amountOnDeliveryBdt: number;
  };
  payment: {
    method: PaymentMethodId;
    walletProvider: WalletProvider | null;
    timing: PaymentTiming;
    status: "PENDING_VERIFICATION" | "PAY_ON_DELIVERY";
    amountSubmittedBdt: number;
    senderNumber: string | null;
    transactionId: string | null;
  };
}

export interface PublicOrderConfirmationResponse {
  replayed: boolean;
  order: PublicOrderConfirmationOrder;
}

export interface CheckoutApiErrorDetails {
  fieldErrors?: Record<string, string[] | undefined>;
  formErrors?: string[];
  minStandaloneTesters?: number;
  eligibleFreeTesters?: number;
}

export class CheckoutApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: CheckoutApiErrorDetails;

  constructor(
    status: number,
    code: string,
    message: string,
    details?: CheckoutApiErrorDetails,
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

function groupBundleVariantIds(
  variantIds: [string, string, string],
): Array<{ variantId: string; quantity: number }> {
  const counts = new Map<string, number>();
  for (const id of variantIds) {
    counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return Array.from(counts.entries())
    .map(([variantId, quantity]) => ({ variantId, quantity }))
    .sort((a, b) => a.variantId.localeCompare(b.variantId));
}

export function buildPublicOrderRequestPayload(params: {
  shipping: CheckoutShippingInput;
  deliveryArea: CheckoutDeliveryArea;
  entries: BagEntry[];
  bundles: BagBundleEntry[];
  freeTesters: BagEntry[];
  paymentState: CheckoutPaymentState;
  subtotalBdt: number;
  deliveryFeeBdt: number;
  requireAdvanceOutsideDhaka: boolean;
}): PublicCreateOrderPayload {
  const normalizedPhone =
    normalizeBangladeshPhone(params.shipping.phone) ??
    params.shipping.phone.trim();
  const trimmedEmail = params.shipping.email.trim();
  const trimmedPostCode = params.shipping.postCode.trim();
  const trimmedNote = params.shipping.customerNote.trim();

  const shippingPayload: PublicCreateOrderPayload["shipping"] = {
    firstName: params.shipping.firstName.trim(),
    lastName: params.shipping.lastName.trim(),
    phone: normalizedPhone,
    address: params.shipping.address.trim(),
    district: params.shipping.district.trim(),
    thana: params.shipping.thana.trim(),
    ...(trimmedEmail ? { email: trimmedEmail } : {}),
    ...(trimmedPostCode ? { postCode: trimmedPostCode } : {}),
  };

  const payment = buildNormalizedPaymentPayload({
    state: params.paymentState,
    subtotalBdt: params.subtotalBdt,
    deliveryFeeBdt: params.deliveryFeeBdt,
    isOutsideDhaka: params.deliveryArea === "OUTSIDE_DHAKA",
    requireAdvanceOutsideDhaka: params.requireAdvanceOutsideDhaka,
  });

  return {
    shipping: shippingPayload,
    deliveryArea: params.deliveryArea,
    items: params.entries.map((entry) => ({
      variantId: entry.variantId,
      quantity: entry.quantity,
    })),
    bundles: params.bundles.map((bundle) => ({
      bundleType: bundle.bundleType,
      items: groupBundleVariantIds(bundle.variantIds),
    })),
    freeTesters: params.freeTesters.map((entry) => ({
      variantId: entry.variantId,
      quantity: entry.quantity,
    })),
    payment,
    ...(trimmedNote ? { customerNote: trimmedNote } : {}),
  };
}

/**
 * Deterministic fingerprint of the normalized checkout payload used to decide
 * whether to reuse an existing Idempotency-Key (retry / double-click) or
 * rotate to a fresh key (customer edited any field, bundle, or free tester).
 */
export function computeCheckoutPayloadFingerprint(
  payload: PublicCreateOrderPayload,
): string {
  const sortedItems = [...payload.items].sort((a, b) =>
    a.variantId.localeCompare(b.variantId),
  );
  const sortedBundles = payload.bundles
    .map((b) => ({
      bundleType: b.bundleType,
      items: [...b.items].sort((a, bItem) =>
        a.variantId.localeCompare(bItem.variantId),
      ),
    }))
    .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
  const sortedFreeTesters = [...payload.freeTesters].sort((a, b) =>
    a.variantId.localeCompare(b.variantId),
  );

  return JSON.stringify({
    shipping: {
      firstName: payload.shipping.firstName,
      lastName: payload.shipping.lastName,
      phone: payload.shipping.phone,
      email: payload.shipping.email?.toLowerCase() ?? null,
      address: payload.shipping.address,
      district: payload.shipping.district,
      thana: payload.shipping.thana,
      postCode: payload.shipping.postCode ?? null,
    },
    deliveryArea: payload.deliveryArea,
    items: sortedItems,
    bundles: sortedBundles,
    freeTesters: sortedFreeTesters,
    payment: payload.payment,
    customerNote: payload.customerNote ?? null,
  });
}

/**
 * Re-fetches live checkout settings from relative /api/settings/checkout when
 * StoreSettings change mid-session (e.g. promo disabled or bundle price edited).
 */
export async function fetchLiveCheckoutSettings(
  signal?: AbortSignal,
): Promise<LoadedPublicCheckoutSettings | null> {
  try {
    const res = await fetch("/api/settings/checkout", {
      method: "GET",
      cache: "no-store",
      signal,
    });
    if (!res.ok) return null;
    const payload: unknown = await res.json();
    return parsePublicCheckoutSettingsPayload(payload);
  } catch {
    return null;
  }
}

function generateClientIdempotencyKey(): string {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (typeof crypto !== "undefined" && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export interface StoredIdempotencyRecord {
  fingerprint: string;
  key: string;
}

export function readStoredIdempotencyRecord(): StoredIdempotencyRecord | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(IDEMPOTENCY_STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) return null;
    const record = parsed as Record<string, unknown>;
    if (
      typeof record.fingerprint === "string" &&
      typeof record.key === "string" &&
      record.key.length >= 8 &&
      record.key.length <= 128 &&
      /^[\x21-\x7E]+$/.test(record.key)
    ) {
      return { fingerprint: record.fingerprint, key: record.key };
    }
    return null;
  } catch {
    return null;
  }
}

export function writeStoredIdempotencyRecord(
  record: StoredIdempotencyRecord,
): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(
      IDEMPOTENCY_STORAGE_KEY,
      JSON.stringify(record),
    );
  } catch {
    // Ignore storage errors (private browsing / quota).
  }
}

export function clearStoredIdempotencyRecord(): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(IDEMPOTENCY_STORAGE_KEY);
  } catch {
    // Ignore storage errors.
  }
}

export function resolveIdempotencyRecord(
  fingerprint: string,
  inMemory: StoredIdempotencyRecord | null,
): StoredIdempotencyRecord {
  if (inMemory && inMemory.fingerprint === fingerprint) {
    return inMemory;
  }
  const fromStorage = readStoredIdempotencyRecord();
  if (fromStorage && fromStorage.fingerprint === fingerprint) {
    return fromStorage;
  }
  const created: StoredIdempotencyRecord = {
    fingerprint,
    key: generateClientIdempotencyKey(),
  };
  writeStoredIdempotencyRecord(created);
  return created;
}

function isValidConfirmationOrder(
  value: unknown,
): value is PublicOrderConfirmationOrder {
  if (typeof value !== "object" || value === null) return false;
  const o = value as Record<string, unknown>;
  if (
    typeof o.orderNumber !== "string" ||
    typeof o.status !== "string" ||
    typeof o.createdAt !== "string" ||
    (o.deliveryArea !== "INSIDE_DHAKA" && o.deliveryArea !== "OUTSIDE_DHAKA")
  ) {
    return false;
  }
  if (
    typeof o.shipping !== "object" ||
    o.shipping === null ||
    typeof o.pricing !== "object" ||
    o.pricing === null ||
    typeof o.payment !== "object" ||
    o.payment === null ||
    !Array.isArray(o.items) ||
    !Array.isArray(o.bundles)
  ) {
    return false;
  }
  const pricing = o.pricing as Record<string, unknown>;
  return (
    typeof pricing.itemsSubtotalBdt === "number" &&
    typeof pricing.deliveryChargeBdt === "number" &&
    typeof pricing.totalBdt === "number"
  );
}

export function readStoredOrderConfirmation(): PublicOrderConfirmationOrder | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(LAST_ORDER_STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return isValidConfirmationOrder(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function writeStoredOrderConfirmation(
  order: PublicOrderConfirmationOrder,
): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(
      LAST_ORDER_STORAGE_KEY,
      JSON.stringify(order),
    );
  } catch {
    // Ignore storage errors.
  }
}

export function clearStoredOrderConfirmation(): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(LAST_ORDER_STORAGE_KEY);
  } catch {
    // Ignore storage errors.
  }
}

/**
 * Reuses the exact NEXT_PUBLIC_WHATSAPP_URL validation pattern from
 * client/src/lib/public-products.ts.
 */
export function buildWhatsAppOrderSupportHref(
  rawBaseUrl: string | undefined,
  orderNumber: string,
): string | null {
  if (!rawBaseUrl) return null;
  const trimmed = rawBaseUrl.trim();
  if (!trimmed) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== "https:") {
    return null;
  }

  parsed.searchParams.set(
    "text",
    `Hello LA ESPERANZA, I have a question about my order ${orderNumber}.`,
  );
  return parsed.toString();
}

export async function submitPublicOrder(
  payload: PublicCreateOrderPayload,
  idempotencyKey: string,
): Promise<PublicOrderConfirmationResponse> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), SUBMIT_TIMEOUT_MS);

  let response: Response;
  try {
    response = await fetch("/api/orders", {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": idempotencyKey,
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
  } catch (err) {
    clearTimeout(timeoutId);
    if (err instanceof DOMException && err.name === "AbortError") {
      throw new CheckoutApiError(
        0,
        "TIMEOUT",
        "The request took too long to respond. Please try again — your order will not be created twice.",
      );
    }
    throw new CheckoutApiError(
      0,
      "NETWORK_ERROR",
      "Could not reach the server. Check your connection and try again — your order will not be created twice.",
    );
  } finally {
    clearTimeout(timeoutId);
  }

  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }

  if (!response.ok) {
    const errRecord =
      typeof body === "object" && body !== null
        ? (body as Record<string, unknown>)
        : {};
    const code =
      typeof errRecord.code === "string"
        ? errRecord.code
        : response.status >= 500
          ? "SERVER_ERROR"
          : "REQUEST_FAILED";
    const message =
      typeof errRecord.error === "string" && errRecord.error.trim().length > 0
        ? errRecord.error
        : response.status >= 500
          ? "Something went wrong on our server. Please try again — your order will not be created twice."
          : "Could not complete your order. Please review your details.";
    const details =
      typeof errRecord.details === "object" && errRecord.details !== null
        ? (errRecord.details as CheckoutApiErrorDetails)
        : undefined;

    throw new CheckoutApiError(response.status, code, message, details);
  }

  const okRecord =
    typeof body === "object" && body !== null
      ? (body as Record<string, unknown>)
      : null;

  if (!okRecord || !isValidConfirmationOrder(okRecord.order)) {
    throw new CheckoutApiError(
      502,
      "INVALID_RESPONSE",
      "Received an unexpected confirmation response. Please contact us on WhatsApp before ordering again.",
    );
  }

  return {
    replayed: okRecord.replayed === true,
    order: okRecord.order,
  };
}
