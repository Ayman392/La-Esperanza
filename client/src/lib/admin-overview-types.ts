import type { AdminExpenseCategory } from "./admin-expenses-types";
import type {
  AdminDeliveryArea,
  AdminDerivedPaymentStatus,
  AdminOrderChannel,
  AdminOrderStatus,
} from "./admin-orders-types";

export const ADMIN_OVERVIEW_RANGES = [
  "today",
  "7d",
  "30d",
  "month",
  "all",
] as const;

export type AdminOverviewRange = (typeof ADMIN_OVERVIEW_RANGES)[number];

export const ADMIN_OVERVIEW_RANGE_LABELS: Record<AdminOverviewRange, string> = {
  today: "Today",
  "7d": "7 days",
  "30d": "30 days",
  month: "This month",
  all: "All time",
};

export const ADMIN_OVERVIEW_SALES_TITLES: Record<AdminOverviewRange, string> = {
  today: "Today's sales",
  "7d": "7-day sales",
  "30d": "30-day sales",
  month: "This month's sales",
  all: "All-time sales",
};

const VALID_RANGES = new Set<string>(ADMIN_OVERVIEW_RANGES);

export function parseAdminOverviewRange(
  raw: string | string[] | undefined,
): AdminOverviewRange {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (value && VALID_RANGES.has(value)) {
    return value as AdminOverviewRange;
  }
  return "30d";
}

export interface AdminOverviewLowStockPreviewItem {
  variantId: string;
  productName: string;
  sizeLabel: string;
  availableStock: number;
  lowStockThreshold: number;
}

export interface AdminOverviewPartnerRow {
  partnerId: string;
  partnerName: string;
  verifiedCollectedBdt: number;
  refundedOutBdt: number;
  businessCashExpensesBdt: number;
  netBusinessCashHeldBdt: number;
  partnerPersonalExpensesBdt: number;
}

export interface AdminOverviewDailyPoint {
  dateDhaka: string;
  label: string;
  orderCount: number;
  totalSalesBdt: number;
  paidBdt: number;
  pendingBdt: number;
}

export interface AdminOverviewRecentOrder {
  id: string;
  orderNumber: string;
  customerName: string;
  channel: AdminOrderChannel;
  status: AdminOrderStatus;
  deliveryArea: AdminDeliveryArea;
  totalBdt: number;
  paymentStatus: AdminDerivedPaymentStatus;
  itemCount: number;
  createdAt: string;
}

export interface AdminOverviewResponse {
  range: AdminOverviewRange;
  period: {
    fromDhaka: string | null;
    toDhaka: string;
    todayDhaka: string;
    chartFromDhaka: string;
    chartToDhaka: string;
  };
  sales: {
    totalSalesBdt: number;
    productRevenueBdt: number;
    deliveryChargedBdt: number;
    orderCount: number;
    priorPeriodSalesBdt: number | null;
    salesChangePct: number | null;
    channels: {
      storefrontBdt: number;
      socialBdt: number;
      quickSaleBdt: number;
    };
    byStatus: Record<AdminOrderStatus, number>;
  };
  today: {
    ordersCount: number;
    yesterdayOrdersCount: number;
    salesBdt: number;
  };
  cashFlow: {
    verifiedCollectedBdt: number;
    refundedBdt: number;
    netCollectedCashBdt: number;
    expensesTotalBdt: number;
    partnerPersonalExpensesBdt: number;
    businessCashExpensesBdt: number;
    netCashProfitBdt: number;
    expensesByCategory: Array<{
      category: AdminExpenseCategory;
      totalBdt: number;
      count: number;
    }>;
    grossMargin: {
      costedOrderCount: number;
      uncostedOrderCount: number;
      costedRevenueBdt: number;
      costedCogsBdt: number;
      grossMarginBdt: number;
    };
  };
  dues: {
    dueFromCourierBdt: number;
    dueFromCourierCount: number;
    codSettledInRangeBdt: number;
    dueFromCustomerBdt: number;
    dueFromCustomerCount: number;
    customersWithDueCount: number;
  };
  partners: AdminOverviewPartnerRow[];
  actionQueue: {
    pendingVerificationPaymentsCount: number;
    pendingVerificationBdt: number;
    newOrdersCount: number;
    confirmedOrdersCount: number;
    packedOrdersCount: number;
    inTransitOrdersCount: number;
    pendingDeliveriesCount: number;
    lowStockCount: number;
    lowStockPreview: AdminOverviewLowStockPreviewItem[];
    hiddenReviewsCount: number;
    demoReviewsCount: number;
  };
  dailySeries: AdminOverviewDailyPoint[];
  recentOrders: AdminOverviewRecentOrder[];
}
