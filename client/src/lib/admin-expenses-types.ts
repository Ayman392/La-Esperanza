export type AdminExpenseCategory =
  | "COURIER_CHARGE"
  | "MATERIALS"
  | "PACKAGING"
  | "MARKETING"
  | "OPERATIONS"
  | "OTHER";

export type AdminExpensePayerType = "PARTNER_PERSONAL" | "BUSINESS_CASH";

export type AdminExpenseCategoryFilter = "ALL" | AdminExpenseCategory;
export type AdminExpensePayerTypeFilter = "ALL" | AdminExpensePayerType;
export type AdminExpenseSort =
  | "DATE_DESC"
  | "DATE_ASC"
  | "AMOUNT_DESC"
  | "AMOUNT_ASC"
  | "CREATED_DESC";

export interface AdminExpensesFilterState {
  q: string;
  category: AdminExpenseCategoryFilter;
  paidByType: AdminExpensePayerTypeFilter;
  paidByUserId: string;
  from: string;
  to: string;
  sort: AdminExpenseSort;
  page: number;
}

export interface AdminExpensePartnerOption {
  id: string;
  name: string;
}

export interface AdminExpenseItem {
  id: string;
  expenseDate: string;
  expenseDateDhaka: string;
  category: AdminExpenseCategory;
  amountBdt: number;
  paidByType: AdminExpensePayerType;
  paidByUser: AdminExpensePartnerOption;
  order: { id: string; orderNumber: string } | null;
  note: string | null;
  createdBy: AdminExpensePartnerOption;
  createdAt: string;
  updatedAt: string;
}

export interface AdminExpenseCategoryBreakdown {
  category: AdminExpenseCategory;
  totalBdt: number;
  count: number;
}

export interface AdminExpensePartnerBreakdown {
  partnerId: string;
  partnerName: string;
  partnerPersonalBdt: number;
  businessCashBdt: number;
  totalBdt: number;
}

export interface AdminExpensesSummary {
  filteredTotalBdt: number;
  filteredCount: number;
  allTimeTotalBdt: number;
  thisMonthTotalBdt: number;
  thisMonthFrom: string;
  thisMonthTo: string;
  partnerPersonalTotalBdt: number;
  businessCashTotalBdt: number;
  categoryBreakdown: AdminExpenseCategoryBreakdown[];
  partnerBreakdown: AdminExpensePartnerBreakdown[];
}

export interface AdminExpensesListResponse {
  items: AdminExpenseItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  summary: AdminExpensesSummary;
  availablePartners: AdminExpensePartnerOption[];
  defaultExpenseDate: string;
}

export const EXPENSE_CATEGORY_LIST: readonly AdminExpenseCategory[] = [
  "COURIER_CHARGE",
  "MATERIALS",
  "PACKAGING",
  "MARKETING",
  "OPERATIONS",
  "OTHER",
];

export const EXPENSE_CATEGORY_LABELS: Record<AdminExpenseCategory, string> = {
  COURIER_CHARGE: "Courier charge",
  MATERIALS: "Materials & oils",
  PACKAGING: "Packaging & bottles",
  MARKETING: "Marketing & ads",
  OPERATIONS: "Operations",
  OTHER: "Other",
};

export const EXPENSE_CATEGORY_TONES: Record<
  AdminExpenseCategory,
  "teal" | "coral" | "ochre"
> = {
  COURIER_CHARGE: "ochre",
  MATERIALS: "teal",
  PACKAGING: "teal",
  MARKETING: "coral",
  OPERATIONS: "ochre",
  OTHER: "ochre",
};

export const EXPENSE_PAYER_TYPE_LABELS: Record<AdminExpensePayerType, string> = {
  PARTNER_PERSONAL: "Partner personal",
  BUSINESS_CASH: "Business cash",
};

const VALID_CATEGORIES = new Set<AdminExpenseCategoryFilter>([
  "ALL",
  ...EXPENSE_CATEGORY_LIST,
]);
const VALID_PAYER_TYPES = new Set<AdminExpensePayerTypeFilter>([
  "ALL",
  "PARTNER_PERSONAL",
  "BUSINESS_CASH",
]);
const VALID_SORTS = new Set<AdminExpenseSort>([
  "DATE_DESC",
  "DATE_ASC",
  "AMOUNT_DESC",
  "AMOUNT_ASC",
  "CREATED_DESC",
]);

function firstParam(
  value: string | string[] | undefined,
): string | undefined {
  if (Array.isArray(value)) return value[0];
  return value;
}

function isYmdString(raw: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return false;
  const parts = raw.split("-");
  const y = Number(parts[0]);
  const m = Number(parts[1]);
  const d = Number(parts[2]);
  const check = new Date(Date.UTC(y, m - 1, d));
  return (
    check.getUTCFullYear() === y &&
    check.getUTCMonth() === m - 1 &&
    check.getUTCDate() === d
  );
}

export function parseAdminExpensesFilters(
  params: Record<string, string | string[] | undefined>,
): AdminExpensesFilterState {
  const q = (firstParam(params.q) ?? "").trim().slice(0, 80);

  const rawCategory = (firstParam(params.category) ?? "").toUpperCase();
  const category: AdminExpenseCategoryFilter = VALID_CATEGORIES.has(
    rawCategory as AdminExpenseCategoryFilter,
  )
    ? (rawCategory as AdminExpenseCategoryFilter)
    : "ALL";

  const rawPayer = (firstParam(params.paidByType) ?? "").toUpperCase();
  const paidByType: AdminExpensePayerTypeFilter = VALID_PAYER_TYPES.has(
    rawPayer as AdminExpensePayerTypeFilter,
  )
    ? (rawPayer as AdminExpensePayerTypeFilter)
    : "ALL";

  const rawPartner = (firstParam(params.paidByUserId) ?? "").trim().slice(0, 64);
  const paidByUserId =
    rawPartner.length > 0 && rawPartner.toUpperCase() !== "ALL"
      ? rawPartner
      : "ALL";

  const rawFrom = (firstParam(params.from) ?? "").trim();
  const rawTo = (firstParam(params.to) ?? "").trim();
  let from = isYmdString(rawFrom) ? rawFrom : "";
  let to = isYmdString(rawTo) ? rawTo : "";
  if (from && to && from > to) {
    from = "";
    to = "";
  }

  const rawSort = (firstParam(params.sort) ?? "").toUpperCase();
  const sort: AdminExpenseSort = VALID_SORTS.has(rawSort as AdminExpenseSort)
    ? (rawSort as AdminExpenseSort)
    : "DATE_DESC";

  const parsedPage = Number.parseInt(firstParam(params.page) ?? "1", 10);
  const page =
    Number.isFinite(parsedPage) && parsedPage >= 1 && parsedPage <= 1000
      ? parsedPage
      : 1;

  return { q, category, paidByType, paidByUserId, from, to, sort, page };
}

export function serializeAdminExpensesFilters(
  filters: AdminExpensesFilterState,
): string {
  const params = new URLSearchParams();
  if (filters.q.trim()) params.set("q", filters.q.trim());
  if (filters.category !== "ALL") params.set("category", filters.category);
  if (filters.paidByType !== "ALL") {
    params.set("paidByType", filters.paidByType);
  }
  if (filters.paidByUserId !== "ALL") {
    params.set("paidByUserId", filters.paidByUserId);
  }
  if (filters.from) params.set("from", filters.from);
  if (filters.to) params.set("to", filters.to);
  if (filters.sort !== "DATE_DESC") params.set("sort", filters.sort);
  if (filters.page > 1) params.set("page", String(filters.page));
  return params.toString();
}

export function formatDhakaYmdReadable(ymd: string): string {
  try {
    const date = new Date(`${ymd}T12:00:00.000+06:00`);
    return new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Dhaka",
      day: "2-digit",
      month: "short",
      year: "numeric",
    }).format(date);
  } catch {
    return ymd;
  }
}
