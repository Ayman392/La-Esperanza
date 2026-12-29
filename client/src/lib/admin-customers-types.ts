import type {
  AdminDeliveryArea,
  AdminDerivedPaymentStatus,
  AdminOrderChannel,
  AdminOrderStatus,
  AdminPaymentMethod,
  AdminPaymentPurpose,
} from "./admin-orders-types";

export type AdminCustomerListFilter = "ALL" | "HAS_DUE" | "REPEAT";
export type AdminCustomerAreaFilter = "ALL" | AdminDeliveryArea;
export type AdminCustomerListSort =
  | "LAST_ORDER_DESC"
  | "TOTAL_SPENT_DESC"
  | "DUE_DESC"
  | "ORDERS_DESC"
  | "CREATED_DESC";

export interface AdminCustomersFilterState {
  q: string;
  filter: AdminCustomerListFilter;
  area: AdminCustomerAreaFilter;
  sort: AdminCustomerListSort;
  page: number;
}

export interface AdminCustomerListItem {
  id: string;
  name: string;
  phone: string;
  email: string | null;
  defaultAddress: string | null;
  defaultArea: AdminDeliveryArea | null;
  notes: string | null;
  orderCount: number;
  totalOrdersCount: number;
  totalSpentBdt: number;
  dueBalanceBdt: number;
  openDueCount: number;
  lastOrderAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AdminCustomersListSummary {
  totalCustomers: number;
  repeatCustomers: number;
  customersWithDue: number;
  totalDueFromCustomersBdt: number;
}

export interface AdminCustomersListResponse {
  items: AdminCustomerListItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  summary: AdminCustomersListSummary;
}

export interface AdminCustomerOpenDue {
  paymentId: string;
  orderId: string;
  orderNumber: string;
  orderStatus: AdminOrderStatus;
  orderTotalBdt: number;
  amountBdt: number;
  method: AdminPaymentMethod;
  purpose: AdminPaymentPurpose;
  notes: string | null;
  createdAt: string;
}

export interface AdminCustomerOrderSummary {
  id: string;
  orderNumber: string;
  status: AdminOrderStatus;
  channel: AdminOrderChannel;
  deliveryArea: AdminDeliveryArea;
  totalBdt: number;
  paymentStatus: AdminDerivedPaymentStatus;
  dueFromCustomerBdt: number;
  itemCount: number;
  createdAt: string;
}

export interface AdminCustomerAuditLog {
  id: string;
  action: string;
  actorName: string | null;
  beforeData: Record<string, unknown> | null;
  afterData: Record<string, unknown> | null;
  createdAt: string;
}

export interface AdminCustomerDetail {
  id: string;
  name: string;
  phone: string;
  email: string | null;
  defaultAddress: string | null;
  defaultArea: AdminDeliveryArea | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
  stats: {
    orderCount: number;
    totalOrdersCount: number;
    cancelledCount: number;
    returnedCount: number;
    totalSpentBdt: number;
    verifiedPaidBdt: number;
    refundedBdt: number;
    dueBalanceBdt: number;
    openDueCount: number;
    lastOrderAt: string | null;
  };
  openDues: AdminCustomerOpenDue[];
  orders: AdminCustomerOrderSummary[];
  ordersLimit: number;
  auditLogs: AdminCustomerAuditLog[];
}

const VALID_FILTERS = new Set<AdminCustomerListFilter>([
  "ALL",
  "HAS_DUE",
  "REPEAT",
]);
const VALID_AREAS = new Set<AdminCustomerAreaFilter>([
  "ALL",
  "INSIDE_DHAKA",
  "OUTSIDE_DHAKA",
  "IN_PERSON",
]);
const VALID_SORTS = new Set<AdminCustomerListSort>([
  "LAST_ORDER_DESC",
  "TOTAL_SPENT_DESC",
  "DUE_DESC",
  "ORDERS_DESC",
  "CREATED_DESC",
]);

function firstParam(
  value: string | string[] | undefined,
): string | undefined {
  if (Array.isArray(value)) return value[0];
  return value;
}

export function parseAdminCustomersFilters(
  params: Record<string, string | string[] | undefined>,
): AdminCustomersFilterState {
  const q = (firstParam(params.q) ?? "").trim().slice(0, 80);

  const rawFilter = (firstParam(params.filter) ?? "").toUpperCase();
  const filter: AdminCustomerListFilter = VALID_FILTERS.has(
    rawFilter as AdminCustomerListFilter,
  )
    ? (rawFilter as AdminCustomerListFilter)
    : "ALL";

  const rawArea = (firstParam(params.area) ?? "").toUpperCase();
  const area: AdminCustomerAreaFilter = VALID_AREAS.has(
    rawArea as AdminCustomerAreaFilter,
  )
    ? (rawArea as AdminCustomerAreaFilter)
    : "ALL";

  const rawSort = (firstParam(params.sort) ?? "").toUpperCase();
  const sort: AdminCustomerListSort = VALID_SORTS.has(
    rawSort as AdminCustomerListSort,
  )
    ? (rawSort as AdminCustomerListSort)
    : "LAST_ORDER_DESC";

  const rawPage = Number.parseInt(firstParam(params.page) ?? "1", 10);
  const page =
    Number.isFinite(rawPage) && rawPage >= 1 && rawPage <= 1000 ? rawPage : 1;

  return { q, filter, area, sort, page };
}

export function serializeAdminCustomersFilters(
  filters: AdminCustomersFilterState,
): string {
  const params = new URLSearchParams();
  if (filters.q.trim()) params.set("q", filters.q.trim());
  if (filters.filter !== "ALL") params.set("filter", filters.filter);
  if (filters.area !== "ALL") params.set("area", filters.area);
  if (filters.sort !== "LAST_ORDER_DESC") params.set("sort", filters.sort);
  if (filters.page > 1) params.set("page", String(filters.page));
  return params.toString();
}
