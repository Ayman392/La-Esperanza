/**
 * Sample placeholder numbers for the /admin dashboard layout.
 * Kept in one file so they can be replaced cleanly once live reporting APIs are built.
 * All money values are whole BDT taka (integers).
 */

export const DASHBOARD_PERIODS = ["7 days", "30 days", "90 days"] as const;
export type DashboardPeriod = (typeof DASHBOARD_PERIODS)[number];

export interface SalesChannelSample {
  label: string;
  amount: number;
}

export interface PeriodStatsSample {
  monthlySales: number;
  salesChange: string;
  channels: readonly SalesChannelSample[];
  todaysOrders: number;
  todaysOrdersChange: string;
  pendingPayments: number;
  pendingPaymentsDetail: string;
  pendingDeliveries: number;
  pendingDeliveriesChange: string;
  lowStock: number;
  lowStockDetail: string;
  codDue: number;
  codTotal: number;
  paymentsToVerify: number;
}

export interface DailySalesPointSample {
  label: string;
  paid: number;
  pending: number;
}

export type RecentOrderStatus =
  | "Paid"
  | "Needs review"
  | "Scheduled"
  | "COD due";

export interface RecentOrderSample {
  id: string;
  order: string;
  channel: string;
  status: RecentOrderStatus;
  amount: number;
}

export const SAMPLE_PERIOD_STATS: Record<DashboardPeriod, PeriodStatsSample> = {
  "7 days": {
    monthlySales: 46800,
    salesChange: "+6.4%",
    channels: [
      { label: "Storefront", amount: 29500 },
      { label: "Social", amount: 11800 },
      { label: "Quick sale", amount: 5500 },
    ],
    todaysOrders: 18,
    todaysOrdersChange: "+4",
    pendingPayments: 6,
    pendingPaymentsDetail: "bKash & Nagad",
    pendingDeliveries: 14,
    pendingDeliveriesChange: "+2",
    lowStock: 4,
    lowStockDetail: "variants under 10",
    codDue: 13600,
    codTotal: 34000,
    paymentsToVerify: 6,
  },
  "30 days": {
    monthlySales: 184500,
    salesChange: "+11.4%",
    channels: [
      { label: "Storefront", amount: 116200 },
      { label: "Social", amount: 46100 },
      { label: "Quick sale", amount: 22200 },
    ],
    todaysOrders: 18,
    todaysOrdersChange: "+4",
    pendingPayments: 6,
    pendingPaymentsDetail: "bKash & Nagad",
    pendingDeliveries: 14,
    pendingDeliveriesChange: "+2",
    lowStock: 4,
    lowStockDetail: "variants under 10",
    codDue: 28400,
    codTotal: 68000,
    paymentsToVerify: 6,
  },
  "90 days": {
    monthlySales: 512400,
    salesChange: "+16.8%",
    channels: [
      { label: "Storefront", amount: 322800 },
      { label: "Social", amount: 128100 },
      { label: "Quick sale", amount: 61500 },
    ],
    todaysOrders: 18,
    todaysOrdersChange: "+4",
    pendingPayments: 6,
    pendingPaymentsDetail: "bKash & Nagad",
    pendingDeliveries: 14,
    pendingDeliveriesChange: "+2",
    lowStock: 4,
    lowStockDetail: "variants under 10",
    codDue: 41200,
    codTotal: 124000,
    paymentsToVerify: 6,
  },
};

export const SAMPLE_DAILY_SALES: readonly DailySalesPointSample[] = [
  { label: "Tue", paid: 5200, pending: 1450 },
  { label: "Wed", paid: 6850, pending: 1900 },
  { label: "Thu", paid: 5900, pending: 1200 },
  { label: "Fri", paid: 8400, pending: 2350 },
  { label: "Sat", paid: 7100, pending: 1650 },
  { label: "Sun", paid: 6300, pending: 1800 },
  { label: "Mon", paid: 9250, pending: 2150 },
];

export const SAMPLE_RECENT_ORDERS: readonly RecentOrderSample[] = [
  {
    id: "LE-1048",
    order: "LE-1048 · Oud Royale 3-Pack",
    channel: "Storefront",
    status: "Paid",
    amount: 2850,
  },
  {
    id: "LE-1047",
    order: "LE-1047 · Amber Noir 15 ml × 2",
    channel: "bKash",
    status: "Needs review",
    amount: 1640,
  },
  {
    id: "LE-1046",
    order: "LE-1046 · Velvet Rose 15 ml",
    channel: "COD",
    status: "COD due",
    amount: 980,
  },
  {
    id: "LE-1045",
    order: "LE-1045 · Pick any 3 Bundle",
    channel: "Social",
    status: "Scheduled",
    amount: 2450,
  },
  {
    id: "LE-1044",
    order: "LE-1044 · Saffron Musk 15 ml",
    channel: "Quick sale",
    status: "Paid",
    amount: 890,
  },
];

export const SAMPLE_ORDER_STATUS_OPTIONS = [
  "All statuses",
  "Paid",
  "Needs review",
  "Scheduled",
  "COD due",
] as const;

const intFormatter = new Intl.NumberFormat("en-US");
const takaNumberFormatter = new Intl.NumberFormat("en-IN", {
  maximumFractionDigits: 0,
});

export function formatWholeNumber(value: number): string {
  return intFormatter.format(Math.round(value));
}

export function formatTaka(value: number): string {
  return `৳${takaNumberFormatter.format(Math.round(value))}`;
}

export type CountFormat = "number" | "taka";

export const formatMetricCount: Record<CountFormat, (value: number) => string> =
  {
    number: formatWholeNumber,
    taka: formatTaka,
  };
