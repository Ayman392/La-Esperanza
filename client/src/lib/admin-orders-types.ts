import type { VariantSize } from "./admin-products-api";
import type { StockMovementType } from "./admin-stock-api";

export type AdminOrderStatus =
  | "NEW"
  | "CONFIRMED"
  | "PACKED"
  | "SENT_TO_PATHAO"
  | "DELIVERED"
  | "CANCELLED"
  | "RETURNED";

export type AdminOrderChannel =
  | "WEBSITE"
  | "WHATSAPP"
  | "MESSENGER"
  | "OTHER_SOCIAL"
  | "QUICK_SALE";

export type AdminDeliveryArea = "INSIDE_DHAKA" | "OUTSIDE_DHAKA" | "IN_PERSON";

export type AdminDerivedPaymentStatus =
  | "UNPAID"
  | "PENDING_VERIFICATION"
  | "PARTIALLY_PAID"
  | "PAID"
  | "DUE_FROM_COURIER"
  | "DUE_FROM_CUSTOMER"
  | "REFUNDED";

export type AdminPaymentMethod = "CASH" | "COD" | "BKASH" | "NAGAD";

export type AdminPaymentPurpose =
  | "ADVANCE_DELIVERY"
  | "ORDER_PAYMENT"
  | "COD_COLLECTION"
  | "DUE_SETTLEMENT"
  | "REFUND";

export type AdminPaymentRecordStatus =
  | "PENDING_VERIFICATION"
  | "VERIFIED"
  | "DUE_FROM_COURIER"
  | "DUE_FROM_CUSTOMER"
  | "REJECTED"
  | "REFUNDED";

export type AdminBundleType = "PICK_3_15ML" | "PICK_3_30ML";
export type AdminOrderItemType = "STANDARD" | "BUNDLE_ITEM" | "FREE_TESTER";

export interface AdminOrderPaymentSummary {
  paidBdt: number;
  pendingVerificationBdt: number;
  dueFromCourierBdt: number;
  dueFromCustomerBdt: number;
  refundedBdt: number;
  remainingBdt: number;
  overallStatus: AdminDerivedPaymentStatus;
}

export interface AdminOrdersListSummary {
  newCount: number;
  pendingVerificationCount: number;
  toShipCount: number;
  codDueBdt: number;
  customerDueBdt: number;
}

export interface AdminOrderListItem {
  id: string;
  orderNumber: string;
  channel: AdminOrderChannel;
  status: AdminOrderStatus;
  deliveryArea: AdminDeliveryArea;
  shippingName: string | null;
  shippingPhone: string | null;
  itemCount: number;
  itemsSubtotalBdt: number;
  discountBdt: number;
  deliveryChargeBdt: number;
  totalBdt: number;
  advanceRequiredBdt: number;
  courierName: string | null;
  trackingNumber: string | null;
  paymentSummary: AdminOrderPaymentSummary;
  createdAt: string;
}

export interface AdminOrdersListResponse {
  items: AdminOrderListItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  summary: AdminOrdersListSummary;
}

export interface AdminOrderPartnerOption {
  id: string;
  name: string;
}

export interface AdminOrderBatchPreview {
  id: string;
  batchNumber: string;
  remainingQty: number;
  filledAt: string;
}

export interface AdminOrderItemBatchAllocation {
  id: string;
  batchId: string;
  batchNumber: string;
  quantity: number;
  restockedQty: number;
  writtenOffQty: number;
  uninspectedQty: number;
}

export interface AdminOrderDetailItem {
  id: string;
  orderBundleId: string | null;
  variantId: string;
  sku: string;
  sizeType: VariantSize;
  itemType: AdminOrderItemType;
  productName: string;
  sizeLabel: string;
  quantity: number;
  unitPriceBdt: number;
  lineTotalBdt: number;
  unitCostBdt: number | null;
  batches: AdminOrderItemBatchAllocation[];
  suggestedBatches: AdminOrderBatchPreview[];
}

export interface AdminOrderDetailPayment {
  id: string;
  method: AdminPaymentMethod;
  purpose: AdminPaymentPurpose;
  status: AdminPaymentRecordStatus;
  amountBdt: number;
  transactionId: string | null;
  senderNumber: string | null;
  holderType: "PARTNER" | "COURIER" | "CUSTOMER_DUE";
  holderUser: { id: string; name: string } | null;
  courierName: string | null;
  verifiedBy: { id: string; name: string } | null;
  verifiedAt: string | null;
  receivedAt: string | null;
  notes: string | null;
  createdAt: string;
}

export interface AdminOrderDetail {
  id: string;
  orderNumber: string;
  channel: AdminOrderChannel;
  status: AdminOrderStatus;
  allowedNextStatuses: AdminOrderStatus[];
  deliveryArea: AdminDeliveryArea;
  shippingName: string | null;
  shippingPhone: string | null;
  shippingAddress: string | null;
  customer: {
    id: string;
    name: string;
    phone: string;
    defaultAddress: string | null;
    defaultArea: AdminDeliveryArea | null;
    notes: string | null;
  } | null;
  itemsSubtotalBdt: number;
  discountBdt: number;
  deliveryChargeBdt: number;
  totalBdt: number;
  advanceRequiredBdt: number;
  courierName: string | null;
  trackingNumber: string | null;
  customerNote: string | null;
  adminNote: string | null;
  createdBy: { id: string; name: string } | null;
  confirmedBy: { id: string; name: string } | null;
  timestamps: {
    createdAt: string;
    updatedAt: string;
    confirmedAt: string | null;
    packedAt: string | null;
    dispatchedAt: string | null;
    deliveredAt: string | null;
    cancelledAt: string | null;
    returnedAt: string | null;
  };
  bundles: Array<{
    id: string;
    bundleType: AdminBundleType;
    bundleTitle: string;
    bundlePriceBdt: number;
  }>;
  items: AdminOrderDetailItem[];
  payments: AdminOrderDetailPayment[];
  paymentSummary: AdminOrderPaymentSummary;
  stockMovements: Array<{
    id: string;
    type: StockMovementType;
    sku: string;
    productName: string;
    sizeLabel: string;
    batchNumber: string | null;
    quantityDelta: number;
    reservedDelta: number;
    reason: string | null;
    actorName: string | null;
    createdAt: string;
  }>;
  auditLogs: Array<{
    id: string;
    action: string;
    reason: string | null;
    actorName: string | null;
    createdAt: string;
  }>;
  availablePartners: AdminOrderPartnerOption[];
}

export interface AdminOrderStoreSettings {
  deliveryInsideDhakaBdt: number;
  deliveryOutsideDhakaBdt: number;
  requireAdvanceOutsideDhaka: boolean;
  bundle3x15mlPriceBdt: number;
  bundle3x30mlPriceBdt: number;
  minStandaloneTesters: number;
  freeTesterOn3x15mlEnabled: boolean;
  freeTesterEvery15mlCount: number;
  freeTesterAppliesToBundle: boolean;
}

export interface AdminOrderVariantOption {
  variantId: string;
  productId: string;
  productName: string;
  productSlug: string;
  sku: string;
  sizeType: VariantSize;
  sizeLabel: string;
  priceBdt: number;
  stockOnHand: number;
  stockReserved: number;
  availableStock: number;
  batches: AdminOrderBatchPreview[];
}

export interface AdminOrdersMetaResponse {
  availablePartners: AdminOrderPartnerOption[];
  storeSettings: AdminOrderStoreSettings;
  variants: AdminOrderVariantOption[];
}

export interface AdminOrdersFilterState {
  q: string;
  status: "ALL" | AdminOrderStatus;
  paymentStatus: "ALL" | AdminDerivedPaymentStatus;
  channel: "ALL" | AdminOrderChannel;
  deliveryArea: "ALL" | AdminDeliveryArea;
  page: number;
}

export const ORDER_STATUS_LABELS: Record<AdminOrderStatus, string> = {
  NEW: "New",
  CONFIRMED: "Confirmed",
  PACKED: "Packed",
  SENT_TO_PATHAO: "Sent to Pathao",
  DELIVERED: "Delivered",
  CANCELLED: "Cancelled",
  RETURNED: "Returned",
};

export const ORDER_STATUS_TONE: Record<
  AdminOrderStatus,
  "teal" | "coral" | "ochre"
> = {
  NEW: "ochre",
  CONFIRMED: "teal",
  PACKED: "ochre",
  SENT_TO_PATHAO: "ochre",
  DELIVERED: "teal",
  CANCELLED: "coral",
  RETURNED: "coral",
};

export const CHANNEL_LABELS: Record<AdminOrderChannel, string> = {
  WEBSITE: "Website",
  WHATSAPP: "WhatsApp",
  MESSENGER: "Messenger",
  OTHER_SOCIAL: "Other social",
  QUICK_SALE: "Quick sale",
};

export const DELIVERY_AREA_LABELS: Record<AdminDeliveryArea, string> = {
  INSIDE_DHAKA: "Inside Dhaka",
  OUTSIDE_DHAKA: "Outside Dhaka",
  IN_PERSON: "In person",
};

export const PAYMENT_STATUS_LABELS: Record<AdminDerivedPaymentStatus, string> = {
  UNPAID: "Unpaid (COD)",
  PENDING_VERIFICATION: "Needs verification",
  PARTIALLY_PAID: "Partially paid",
  PAID: "Paid",
  DUE_FROM_COURIER: "COD due (Pathao)",
  DUE_FROM_CUSTOMER: "Customer due",
  REFUNDED: "Refunded",
};

export const PAYMENT_STATUS_TONE: Record<
  AdminDerivedPaymentStatus,
  "teal" | "coral" | "ochre"
> = {
  UNPAID: "ochre",
  PENDING_VERIFICATION: "coral",
  PARTIALLY_PAID: "ochre",
  PAID: "teal",
  DUE_FROM_COURIER: "ochre",
  DUE_FROM_CUSTOMER: "coral",
  REFUNDED: "coral",
};

export const PAYMENT_RECORD_STATUS_LABELS: Record<
  AdminPaymentRecordStatus,
  string
> = {
  PENDING_VERIFICATION: "Needs verification",
  VERIFIED: "Verified",
  DUE_FROM_COURIER: "Due from courier",
  DUE_FROM_CUSTOMER: "Due from customer",
  REJECTED: "Rejected",
  REFUNDED: "Refunded",
};

export const PAYMENT_RECORD_STATUS_TONE: Record<
  AdminPaymentRecordStatus,
  "teal" | "coral" | "ochre"
> = {
  PENDING_VERIFICATION: "coral",
  VERIFIED: "teal",
  DUE_FROM_COURIER: "ochre",
  DUE_FROM_CUSTOMER: "coral",
  REJECTED: "coral",
  REFUNDED: "coral",
};

export const PAYMENT_METHOD_LABELS: Record<AdminPaymentMethod, string> = {
  CASH: "Cash",
  COD: "COD",
  BKASH: "bKash",
  NAGAD: "Nagad",
};

export const PAYMENT_PURPOSE_LABELS: Record<AdminPaymentPurpose, string> = {
  ADVANCE_DELIVERY: "Advance delivery",
  ORDER_PAYMENT: "Order payment",
  COD_COLLECTION: "COD collection",
  DUE_SETTLEMENT: "Due settlement",
  REFUND: "Refund",
};

export function formatAdminBdt(amount: number): string {
  const whole = Math.round(amount);
  const sign = whole < 0 ? "-" : "";
  return `${sign}৳${Math.abs(whole).toLocaleString("en-US")}`;
}

export function formatDhakaDateTime(iso: string): string {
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

const VALID_STATUSES = new Set<string>(Object.keys(ORDER_STATUS_LABELS));
const VALID_PAYMENT_STATUSES = new Set<string>(
  Object.keys(PAYMENT_STATUS_LABELS),
);
const VALID_CHANNELS = new Set<string>(Object.keys(CHANNEL_LABELS));
const VALID_AREAS = new Set<string>(Object.keys(DELIVERY_AREA_LABELS));

export function parseAdminOrdersFilters(raw: {
  q?: string;
  status?: string;
  paymentStatus?: string;
  channel?: string;
  deliveryArea?: string;
  page?: string;
}): AdminOrdersFilterState {
  const q = typeof raw.q === "string" ? raw.q.trim().slice(0, 100) : "";
  const status =
    raw.status && VALID_STATUSES.has(raw.status)
      ? (raw.status as AdminOrderStatus)
      : "ALL";
  const paymentStatus =
    raw.paymentStatus && VALID_PAYMENT_STATUSES.has(raw.paymentStatus)
      ? (raw.paymentStatus as AdminDerivedPaymentStatus)
      : "ALL";
  const channel =
    raw.channel && VALID_CHANNELS.has(raw.channel)
      ? (raw.channel as AdminOrderChannel)
      : "ALL";
  const deliveryArea =
    raw.deliveryArea && VALID_AREAS.has(raw.deliveryArea)
      ? (raw.deliveryArea as AdminDeliveryArea)
      : "ALL";
  const parsedPage = raw.page ? Number.parseInt(raw.page, 10) : 1;
  const page =
    Number.isFinite(parsedPage) && parsedPage >= 1 && parsedPage <= 1000
      ? parsedPage
      : 1;

  return { q, status, paymentStatus, channel, deliveryArea, page };
}

export function serializeAdminOrdersFilters(
  filters: AdminOrdersFilterState,
): URLSearchParams {
  const params = new URLSearchParams();
  if (filters.q.trim()) params.set("q", filters.q.trim());
  if (filters.status !== "ALL") params.set("status", filters.status);
  if (filters.paymentStatus !== "ALL") {
    params.set("paymentStatus", filters.paymentStatus);
  }
  if (filters.channel !== "ALL") params.set("channel", filters.channel);
  if (filters.deliveryArea !== "ALL") {
    params.set("deliveryArea", filters.deliveryArea);
  }
  if (filters.page > 1) params.set("page", String(filters.page));
  return params;
}
