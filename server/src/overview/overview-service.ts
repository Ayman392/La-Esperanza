import { prisma } from "../db/prisma.js";
import {
  Prisma,
  type DeliveryArea,
  type ExpenseCategory,
  type OrderChannel,
  type OrderStatus,
  type PaymentStatus,
} from "../generated/prisma/client.js";
import type { DerivedPaymentStatus } from "../orders/order-service.js";
import type { OverviewRange } from "./overview-schemas.js";

export interface AdminOverviewResponseDto {
  range: OverviewRange;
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
    byStatus: Record<OrderStatus, number>;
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
      category: ExpenseCategory;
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
  partners: Array<{
    partnerId: string;
    partnerName: string;
    verifiedCollectedBdt: number;
    refundedOutBdt: number;
    businessCashExpensesBdt: number;
    netBusinessCashHeldBdt: number;
    partnerPersonalExpensesBdt: number;
  }>;
  actionQueue: {
    pendingVerificationPaymentsCount: number;
    pendingVerificationBdt: number;
    newOrdersCount: number;
    confirmedOrdersCount: number;
    packedOrdersCount: number;
    inTransitOrdersCount: number;
    pendingDeliveriesCount: number;
    lowStockCount: number;
    lowStockPreview: Array<{
      variantId: string;
      productName: string;
      sizeLabel: string;
      availableStock: number;
      lowStockThreshold: number;
    }>;
    hiddenReviewsCount: number;
    demoReviewsCount: number;
  };
  dailySeries: Array<{
    dateDhaka: string;
    label: string;
    orderCount: number;
    totalSalesBdt: number;
    paidBdt: number;
    pendingBdt: number;
  }>;
  recentOrders: Array<{
    id: string;
    orderNumber: string;
    customerName: string;
    channel: OrderChannel;
    status: OrderStatus;
    deliveryArea: DeliveryArea;
    totalBdt: number;
    paymentStatus: DerivedPaymentStatus;
    itemCount: number;
    createdAt: string;
  }>;
}

const DHAKA_YMD_FORMATTER = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Dhaka",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const DHAKA_SHORT_WEEKDAY_FORMATTER = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Dhaka",
  weekday: "short",
  day: "numeric",
});

const DHAKA_DAY_MONTH_FORMATTER = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Dhaka",
  day: "numeric",
  month: "short",
});

const ALL_ORDER_STATUSES: readonly OrderStatus[] = [
  "NEW",
  "CONFIRMED",
  "PACKED",
  "SENT_TO_PATHAO",
  "DELIVERED",
  "CANCELLED",
  "RETURNED",
];

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function formatDateToDhakaYmd(date: Date): string {
  return DHAKA_YMD_FORMATTER.format(date);
}

function parseYmd(ymd: string): { year: number; month: number; day: number } {
  const parts = ymd.split("-");
  return {
    year: Number(parts[0]),
    month: Number(parts[1]),
    day: Number(parts[2]),
  };
}

function addDaysToYmd(ymd: string, deltaDays: number): string {
  const { year, month, day } = parseYmd(ymd);
  const utc = new Date(Date.UTC(year, month - 1, day + deltaDays));
  return `${String(utc.getUTCFullYear()).padStart(4, "0")}-${pad2(utc.getUTCMonth() + 1)}-${pad2(utc.getUTCDate())}`;
}

function dhakaYmdStartUtc(ymd: string): Date {
  return new Date(`${ymd}T00:00:00.000+06:00`);
}

function dhakaYmdNextDayStartUtc(ymd: string): Date {
  return dhakaYmdStartUtc(addDaysToYmd(ymd, 1));
}

function formatBucketLabel(ymd: string, isShortRange: boolean): string {
  const noon = new Date(`${ymd}T12:00:00.000+06:00`);
  return isShortRange
    ? DHAKA_SHORT_WEEKDAY_FORMATTER.format(noon)
    : DHAKA_DAY_MONTH_FORMATTER.format(noon);
}

interface ResolvedDateWindows {
  todayDhaka: string;
  todayStartUtc: Date;
  tomorrowStartUtc: Date;
  yesterdayStartUtc: Date;
  fromDhaka: string | null;
  toDhaka: string;
  rangeStartUtc: Date | null;
  rangeEndUtc: Date;
  priorStartUtc: Date | null;
  priorEndUtc: Date | null;
  chartFromDhaka: string;
  chartToDhaka: string;
  chartStartUtc: Date;
  chartEndUtc: Date;
}

export function resolveOverviewWindows(
  range: OverviewRange,
  now = new Date(),
): ResolvedDateWindows {
  const todayDhaka = formatDateToDhakaYmd(now);
  const todayStartUtc = dhakaYmdStartUtc(todayDhaka);
  const tomorrowStartUtc = dhakaYmdNextDayStartUtc(todayDhaka);
  const yesterdayDhaka = addDaysToYmd(todayDhaka, -1);
  const yesterdayStartUtc = dhakaYmdStartUtc(yesterdayDhaka);

  if (range === "today") {
    const chartFromDhaka = addDaysToYmd(todayDhaka, -6);
    return {
      todayDhaka,
      todayStartUtc,
      tomorrowStartUtc,
      yesterdayStartUtc,
      fromDhaka: todayDhaka,
      toDhaka: todayDhaka,
      rangeStartUtc: todayStartUtc,
      rangeEndUtc: tomorrowStartUtc,
      priorStartUtc: yesterdayStartUtc,
      priorEndUtc: todayStartUtc,
      chartFromDhaka,
      chartToDhaka: todayDhaka,
      chartStartUtc: dhakaYmdStartUtc(chartFromDhaka),
      chartEndUtc: tomorrowStartUtc,
    };
  }

  if (range === "7d") {
    const fromDhaka = addDaysToYmd(todayDhaka, -6);
    const priorFromDhaka = addDaysToYmd(todayDhaka, -13);
    const rangeStartUtc = dhakaYmdStartUtc(fromDhaka);
    return {
      todayDhaka,
      todayStartUtc,
      tomorrowStartUtc,
      yesterdayStartUtc,
      fromDhaka,
      toDhaka: todayDhaka,
      rangeStartUtc,
      rangeEndUtc: tomorrowStartUtc,
      priorStartUtc: dhakaYmdStartUtc(priorFromDhaka),
      priorEndUtc: rangeStartUtc,
      chartFromDhaka: fromDhaka,
      chartToDhaka: todayDhaka,
      chartStartUtc: rangeStartUtc,
      chartEndUtc: tomorrowStartUtc,
    };
  }

  if (range === "30d") {
    const fromDhaka = addDaysToYmd(todayDhaka, -29);
    const priorFromDhaka = addDaysToYmd(todayDhaka, -59);
    const rangeStartUtc = dhakaYmdStartUtc(fromDhaka);
    return {
      todayDhaka,
      todayStartUtc,
      tomorrowStartUtc,
      yesterdayStartUtc,
      fromDhaka,
      toDhaka: todayDhaka,
      rangeStartUtc,
      rangeEndUtc: tomorrowStartUtc,
      priorStartUtc: dhakaYmdStartUtc(priorFromDhaka),
      priorEndUtc: rangeStartUtc,
      chartFromDhaka: fromDhaka,
      chartToDhaka: todayDhaka,
      chartStartUtc: rangeStartUtc,
      chartEndUtc: tomorrowStartUtc,
    };
  }

  if (range === "month") {
    const { year, month, day } = parseYmd(todayDhaka);
    const fromDhaka = `${String(year).padStart(4, "0")}-${pad2(month)}-01`;
    const rangeStartUtc = dhakaYmdStartUtc(fromDhaka);

    // Compare elapsed MTD days vs the same day count in the prior calendar month,
    // clamped to the prior month's last day (e.g. Mar 31 -> Feb 1..28/29).
    const prevYear = month === 1 ? year - 1 : year;
    const prevMonth = month === 1 ? 12 : month - 1;
    const prevMonthLastDay = new Date(
      Date.UTC(prevYear, prevMonth, 0),
    ).getUTCDate();
    const prevEndDay = Math.min(day, prevMonthLastDay);
    const priorFromDhaka = `${String(prevYear).padStart(4, "0")}-${pad2(prevMonth)}-01`;
    const priorToDhaka = `${String(prevYear).padStart(4, "0")}-${pad2(prevMonth)}-${pad2(prevEndDay)}`;

    return {
      todayDhaka,
      todayStartUtc,
      tomorrowStartUtc,
      yesterdayStartUtc,
      fromDhaka,
      toDhaka: todayDhaka,
      rangeStartUtc,
      rangeEndUtc: tomorrowStartUtc,
      priorStartUtc: dhakaYmdStartUtc(priorFromDhaka),
      priorEndUtc: dhakaYmdNextDayStartUtc(priorToDhaka),
      chartFromDhaka: fromDhaka,
      chartToDhaka: todayDhaka,
      chartStartUtc: rangeStartUtc,
      chartEndUtc: tomorrowStartUtc,
    };
  }

  // "all"
  const chartFromDhaka = addDaysToYmd(todayDhaka, -29);
  return {
    todayDhaka,
    todayStartUtc,
    tomorrowStartUtc,
    yesterdayStartUtc,
    fromDhaka: null,
    toDhaka: todayDhaka,
    rangeStartUtc: null,
    rangeEndUtc: tomorrowStartUtc,
    priorStartUtc: null,
    priorEndUtc: null,
    chartFromDhaka,
    chartToDhaka: todayDhaka,
    chartStartUtc: dhakaYmdStartUtc(chartFromDhaka),
    chartEndUtc: tomorrowStartUtc,
  };
}

function deriveOrderPaymentStatus(
  totalBdt: number,
  payments: ReadonlyArray<{ status: PaymentStatus; amountBdt: number }>,
): DerivedPaymentStatus {
  let paidBdt = 0;
  let pendingVerificationBdt = 0;
  let dueFromCourierBdt = 0;
  let dueFromCustomerBdt = 0;
  let refundedBdt = 0;

  for (const p of payments) {
    switch (p.status) {
      case "VERIFIED":
        paidBdt += p.amountBdt;
        break;
      case "PENDING_VERIFICATION":
        pendingVerificationBdt += p.amountBdt;
        break;
      case "DUE_FROM_COURIER":
        dueFromCourierBdt += p.amountBdt;
        break;
      case "DUE_FROM_CUSTOMER":
        dueFromCustomerBdt += p.amountBdt;
        break;
      case "REFUNDED":
        refundedBdt += p.amountBdt;
        break;
      case "REJECTED":
        break;
    }
  }

  if (refundedBdt > 0 && paidBdt <= refundedBdt) {
    return "REFUNDED";
  }
  if (pendingVerificationBdt > 0) {
    return "PENDING_VERIFICATION";
  }
  if (paidBdt >= totalBdt && totalBdt > 0) {
    return "PAID";
  }
  if (dueFromCustomerBdt > 0) {
    return "DUE_FROM_CUSTOMER";
  }
  if (dueFromCourierBdt > 0) {
    return "DUE_FROM_COURIER";
  }
  if (paidBdt > 0) {
    return "PARTIALLY_PAID";
  }
  return "UNPAID";
}

interface RawSalesAggRow {
  totalSalesBdt: number;
  productRevenueBdt: number;
  deliveryChargedBdt: number;
  orderCount: number;
  storefrontBdt: number;
  socialBdt: number;
  quickSaleBdt: number;
}

interface RawStatusCountRow {
  status: OrderStatus;
  count: number;
}

interface RawPriorSalesRow {
  priorSalesBdt: number;
}

interface RawTodayRow {
  ordersCount: number;
  yesterdayOrdersCount: number;
  salesBdt: number;
}

interface RawCashPaymentsRow {
  verifiedCollectedBdt: number;
  refundedBdt: number;
  codSettledInRangeBdt: number;
}

interface RawExpensesAggRow {
  expensesTotalBdt: number;
  partnerPersonalExpensesBdt: number;
  businessCashExpensesBdt: number;
}

interface RawExpenseCategoryRow {
  category: ExpenseCategory;
  totalBdt: number;
  count: number;
}

interface RawGrossMarginRow {
  costedOrderCount: number;
  uncostedOrderCount: number;
  costedRevenueBdt: number;
  costedCogsBdt: number;
}

interface RawDuesAndPendingRow {
  dueFromCourierBdt: number;
  dueFromCourierCount: number;
  dueFromCustomerBdt: number;
  dueFromCustomerCount: number;
  customersWithDueCount: number;
  pendingVerificationPaymentsCount: number;
  pendingVerificationBdt: number;
}

interface RawPartnerCashRow {
  partnerId: string;
  partnerName: string;
  verifiedCollectedBdt: number;
  refundedOutBdt: number;
  businessCashExpensesBdt: number;
  partnerPersonalExpensesBdt: number;
}

interface RawOrderQueueRow {
  newOrdersCount: number;
  confirmedOrdersCount: number;
  packedOrdersCount: number;
  inTransitOrdersCount: number;
}

interface RawLowStockCountRow {
  lowStockCount: number;
}

interface RawLowStockPreviewRow {
  variantId: string;
  productName: string;
  sizeLabel: string;
  availableStock: number;
  lowStockThreshold: number;
}

interface RawReviewQueueRow {
  hiddenReviewsCount: number;
  demoReviewsCount: number;
}

interface RawDailyBucketRow {
  dateDhaka: string;
  orderCount: number;
  totalSalesBdt: number;
  paidBdt: number;
  pendingBdt: number;
}

export async function getAdminOverview(
  range: OverviewRange,
  options?: { now?: Date },
): Promise<AdminOverviewResponseDto> {
  const w = resolveOverviewWindows(range, options?.now ?? new Date());

  const orderRangeCondition = w.rangeStartUtc
    ? Prisma.sql`o."createdAt" >= ${w.rangeStartUtc} AND o."createdAt" < ${w.rangeEndUtc}`
    : Prisma.sql`TRUE`;

  const verifiedCashRangeCondition = w.rangeStartUtc
    ? Prisma.sql`COALESCE(p."receivedAt", p."verifiedAt", p."createdAt") >= ${w.rangeStartUtc} AND COALESCE(p."receivedAt", p."verifiedAt", p."createdAt") < ${w.rangeEndUtc}`
    : Prisma.sql`TRUE`;

  const refundedCashRangeCondition = w.rangeStartUtc
    ? Prisma.sql`COALESCE(p."verifiedAt", p."createdAt") >= ${w.rangeStartUtc} AND COALESCE(p."verifiedAt", p."createdAt") < ${w.rangeEndUtc}`
    : Prisma.sql`TRUE`;

  const expenseRangeCondition = w.rangeStartUtc
    ? Prisma.sql`e."expenseDate" >= ${w.rangeStartUtc} AND e."expenseDate" < ${w.rangeEndUtc}`
    : Prisma.sql`TRUE`;

  const [
    salesRows,
    statusRows,
    priorSalesRows,
    todayRows,
    cashPaymentRows,
    expensesAggRows,
    expenseCategoryRows,
    grossMarginRows,
    duesAndPendingRows,
    partnerCashRows,
    orderQueueRows,
    lowStockCountRows,
    lowStockPreviewRows,
    reviewQueueRows,
    dailyBucketRows,
    recentOrderRecords,
  ] = await Promise.all([
    // 1. Range sales (excluding CANCELLED and RETURNED)
    prisma.$queryRaw<RawSalesAggRow[]>(Prisma.sql`
      SELECT
        COALESCE(SUM(o."totalBdt"), 0)::int AS "totalSalesBdt",
        COALESCE(SUM(o."itemsSubtotalBdt" - o."discountBdt"), 0)::int AS "productRevenueBdt",
        COALESCE(SUM(o."deliveryChargeBdt"), 0)::int AS "deliveryChargedBdt",
        COUNT(*)::int AS "orderCount",
        COALESCE(SUM(o."totalBdt") FILTER (WHERE o."channel" = 'WEBSITE'), 0)::int AS "storefrontBdt",
        COALESCE(SUM(o."totalBdt") FILTER (WHERE o."channel" IN ('WHATSAPP', 'MESSENGER', 'OTHER_SOCIAL')), 0)::int AS "socialBdt",
        COALESCE(SUM(o."totalBdt") FILTER (WHERE o."channel" = 'QUICK_SALE'), 0)::int AS "quickSaleBdt"
      FROM "Order" o
      WHERE o."status" NOT IN ('CANCELLED', 'RETURNED')
        AND ${orderRangeCondition}
    `),

    // 2. Order counts by status within range
    prisma.$queryRaw<RawStatusCountRow[]>(Prisma.sql`
      SELECT
        o."status" AS "status",
        COUNT(*)::int AS "count"
      FROM "Order" o
      WHERE ${orderRangeCondition}
      GROUP BY o."status"
    `),

    // 3. Prior period sales for comparison (null when range === "all")
    w.priorStartUtc && w.priorEndUtc
      ? prisma.$queryRaw<RawPriorSalesRow[]>(Prisma.sql`
          SELECT
            COALESCE(SUM(o."totalBdt"), 0)::int AS "priorSalesBdt"
          FROM "Order" o
          WHERE o."status" NOT IN ('CANCELLED', 'RETURNED')
            AND o."createdAt" >= ${w.priorStartUtc}
            AND o."createdAt" < ${w.priorEndUtc}
        `)
      : Promise.resolve<RawPriorSalesRow[]>([]),

    // 4. Today vs yesterday in Asia/Dhaka (non-cancelled, non-returned)
    prisma.$queryRaw<RawTodayRow[]>(Prisma.sql`
      SELECT
        COUNT(*) FILTER (WHERE o."createdAt" >= ${w.todayStartUtc})::int AS "ordersCount",
        COUNT(*) FILTER (WHERE o."createdAt" < ${w.todayStartUtc})::int AS "yesterdayOrdersCount",
        COALESCE(SUM(o."totalBdt") FILTER (WHERE o."createdAt" >= ${w.todayStartUtc}), 0)::int AS "salesBdt"
      FROM "Order" o
      WHERE o."status" NOT IN ('CANCELLED', 'RETURNED')
        AND o."createdAt" >= ${w.yesterdayStartUtc}
        AND o."createdAt" < ${w.tomorrowStartUtc}
    `),

    // 5. Verified cash in & refunds out in range (includes real verified/refunded
    // cash rows even on cancelled/returned orders so net cash stays honest)
    prisma.$queryRaw<RawCashPaymentsRow[]>(Prisma.sql`
      SELECT
        COALESCE(SUM(p."amountBdt") FILTER (
          WHERE p."status" = 'VERIFIED' AND ${verifiedCashRangeCondition}
        ), 0)::int AS "verifiedCollectedBdt",
        COALESCE(SUM(p."amountBdt") FILTER (
          WHERE p."status" = 'REFUNDED' AND ${refundedCashRangeCondition}
        ), 0)::int AS "refundedBdt",
        COALESCE(SUM(p."amountBdt") FILTER (
          WHERE p."status" = 'VERIFIED'
            AND p."purpose" = 'COD_COLLECTION'
            AND ${verifiedCashRangeCondition}
        ), 0)::int AS "codSettledInRangeBdt"
      FROM "Payment" p
      WHERE p."status" IN ('VERIFIED', 'REFUNDED')
    `),

    // 6. Expenses totals split by payer type in range
    prisma.$queryRaw<RawExpensesAggRow[]>(Prisma.sql`
      SELECT
        COALESCE(SUM(e."amountBdt"), 0)::int AS "expensesTotalBdt",
        COALESCE(SUM(e."amountBdt") FILTER (WHERE e."paidByType" = 'PARTNER_PERSONAL'), 0)::int AS "partnerPersonalExpensesBdt",
        COALESCE(SUM(e."amountBdt") FILTER (WHERE e."paidByType" = 'BUSINESS_CASH'), 0)::int AS "businessCashExpensesBdt"
      FROM "Expense" e
      WHERE ${expenseRangeCondition}
    `),

    // 7. Expenses by category in range
    prisma.$queryRaw<RawExpenseCategoryRow[]>(Prisma.sql`
      SELECT
        e."category" AS "category",
        COALESCE(SUM(e."amountBdt"), 0)::int AS "totalBdt",
        COUNT(*)::int AS "count"
      FROM "Expense" e
      WHERE ${expenseRangeCondition}
      GROUP BY e."category"
      ORDER BY "totalBdt" DESC, e."category" ASC
    `),

    // 8. Product gross margin strictly on fully costed non-cancelled/non-returned orders.
    // OrderService copies variant.costBdt onto STANDARD, BUNDLE_ITEM, and FREE_TESTER
    // lines (and refreshes them on dispatch). An order is counted as fully costed only
    // when every one of its line items has a non-null unitCostBdt; costedRevenueBdt
    // uses product revenue (itemsSubtotalBdt - discountBdt, excluding deliveryChargeBdt).
    prisma.$queryRaw<RawGrossMarginRow[]>(Prisma.sql`
      WITH order_item_costs AS (
        SELECT
          oi."orderId" AS order_id,
          COUNT(*)::int AS item_line_count,
          COUNT(*) FILTER (WHERE oi."unitCostBdt" IS NULL)::int AS missing_cost_count,
          COALESCE(SUM(oi."unitCostBdt" * oi."quantity"), 0)::int AS order_cogs_bdt
        FROM "OrderItem" oi
        GROUP BY oi."orderId"
      )
      SELECT
        COUNT(*) FILTER (
          WHERE COALESCE(c.item_line_count, 0) > 0 AND COALESCE(c.missing_cost_count, 1) = 0
        )::int AS "costedOrderCount",
        COUNT(*) FILTER (
          WHERE COALESCE(c.item_line_count, 0) = 0 OR COALESCE(c.missing_cost_count, 1) > 0
        )::int AS "uncostedOrderCount",
        COALESCE(SUM(o."itemsSubtotalBdt" - o."discountBdt") FILTER (
          WHERE COALESCE(c.item_line_count, 0) > 0 AND COALESCE(c.missing_cost_count, 1) = 0
        ), 0)::int AS "costedRevenueBdt",
        COALESCE(SUM(c.order_cogs_bdt) FILTER (
          WHERE COALESCE(c.item_line_count, 0) > 0 AND COALESCE(c.missing_cost_count, 1) = 0
        ), 0)::int AS "costedCogsBdt"
      FROM "Order" o
      LEFT JOIN order_item_costs c ON c.order_id = o."id"
      WHERE o."status" NOT IN ('CANCELLED', 'RETURNED')
        AND ${orderRangeCondition}
    `),

    // 9. Point-in-time open dues (active + returned orders, excluding CANCELLED)
    // and pending payment verifications
    prisma.$queryRaw<RawDuesAndPendingRow[]>(Prisma.sql`
      SELECT
        COALESCE(SUM(p."amountBdt") FILTER (WHERE p."status" = 'DUE_FROM_COURIER'), 0)::int AS "dueFromCourierBdt",
        COUNT(*) FILTER (WHERE p."status" = 'DUE_FROM_COURIER')::int AS "dueFromCourierCount",
        COALESCE(SUM(p."amountBdt") FILTER (WHERE p."status" = 'DUE_FROM_CUSTOMER'), 0)::int AS "dueFromCustomerBdt",
        COUNT(*) FILTER (WHERE p."status" = 'DUE_FROM_CUSTOMER')::int AS "dueFromCustomerCount",
        COUNT(DISTINCT o."customerId") FILTER (
          WHERE p."status" = 'DUE_FROM_CUSTOMER' AND o."customerId" IS NOT NULL
        )::int AS "customersWithDueCount",
        COUNT(*) FILTER (WHERE p."status" = 'PENDING_VERIFICATION')::int AS "pendingVerificationPaymentsCount",
        COALESCE(SUM(p."amountBdt") FILTER (WHERE p."status" = 'PENDING_VERIFICATION'), 0)::int AS "pendingVerificationBdt"
      FROM "Payment" p
      JOIN "Order" o ON o."id" = p."orderId"
      WHERE o."status" <> 'CANCELLED'
        AND p."status" IN ('DUE_FROM_COURIER', 'DUE_FROM_CUSTOMER', 'PENDING_VERIFICATION')
    `),

    // 10. All-time per-partner business cash held & personal expenses (strictly { partnerId, partnerName })
    prisma.$queryRaw<RawPartnerCashRow[]>(Prisma.sql`
      WITH partner_payments AS (
        SELECT
          p."holderUserId" AS partner_id,
          COALESCE(SUM(p."amountBdt") FILTER (WHERE p."status" = 'VERIFIED'), 0)::int AS verified_collected_bdt,
          COALESCE(SUM(p."amountBdt") FILTER (WHERE p."status" = 'REFUNDED'), 0)::int AS refunded_out_bdt
        FROM "Payment" p
        WHERE p."holderType" = 'PARTNER'
          AND p."holderUserId" IS NOT NULL
          AND p."status" IN ('VERIFIED', 'REFUNDED')
        GROUP BY p."holderUserId"
      ),
      partner_expenses AS (
        SELECT
          e."paidByUserId" AS partner_id,
          COALESCE(SUM(e."amountBdt") FILTER (WHERE e."paidByType" = 'BUSINESS_CASH'), 0)::int AS business_cash_expenses_bdt,
          COALESCE(SUM(e."amountBdt") FILTER (WHERE e."paidByType" = 'PARTNER_PERSONAL'), 0)::int AS partner_personal_expenses_bdt
        FROM "Expense" e
        GROUP BY e."paidByUserId"
      )
      SELECT
        u."id" AS "partnerId",
        u."name" AS "partnerName",
        COALESCE(pp.verified_collected_bdt, 0)::int AS "verifiedCollectedBdt",
        COALESCE(pp.refunded_out_bdt, 0)::int AS "refundedOutBdt",
        COALESCE(pe.business_cash_expenses_bdt, 0)::int AS "businessCashExpensesBdt",
        COALESCE(pe.partner_personal_expenses_bdt, 0)::int AS "partnerPersonalExpensesBdt"
      FROM "User" u
      LEFT JOIN partner_payments pp ON pp.partner_id = u."id"
      LEFT JOIN partner_expenses pe ON pe.partner_id = u."id"
      WHERE u."role" = 'OWNER' AND u."isActive" = true
      ORDER BY u."name" ASC, u."id" ASC
    `),

    // 11. Point-in-time operational order queue counts
    prisma.$queryRaw<RawOrderQueueRow[]>(Prisma.sql`
      SELECT
        COUNT(*) FILTER (WHERE o."status" = 'NEW')::int AS "newOrdersCount",
        COUNT(*) FILTER (WHERE o."status" = 'CONFIRMED')::int AS "confirmedOrdersCount",
        COUNT(*) FILTER (WHERE o."status" = 'PACKED')::int AS "packedOrdersCount",
        COUNT(*) FILTER (WHERE o."status" = 'SENT_TO_PATHAO')::int AS "inTransitOrdersCount"
      FROM "Order" o
      WHERE o."status" IN ('NEW', 'CONFIRMED', 'PACKED', 'SENT_TO_PATHAO')
    `),

    // 12. Active low-stock count (matches stock-service.ts exactly)
    prisma.$queryRaw<RawLowStockCountRow[]>(Prisma.sql`
      SELECT
        COUNT(*) FILTER (
          WHERE (v."stockOnHand" - v."stockReserved") <= v."lowStockThreshold"
        )::int AS "lowStockCount"
      FROM "ProductVariant" v
      JOIN "Product" p ON p."id" = v."productId"
      WHERE p."isActive" = true AND v."isActive" = true
    `),

    // 13. Top 5 lowest-available active low-stock variants
    prisma.$queryRaw<RawLowStockPreviewRow[]>(Prisma.sql`
      SELECT
        v."id" AS "variantId",
        p."name" AS "productName",
        v."sizeLabel" AS "sizeLabel",
        (v."stockOnHand" - v."stockReserved")::int AS "availableStock",
        v."lowStockThreshold"::int AS "lowStockThreshold"
      FROM "ProductVariant" v
      JOIN "Product" p ON p."id" = v."productId"
      WHERE p."isActive" = true
        AND v."isActive" = true
        AND (v."stockOnHand" - v."stockReserved") <= v."lowStockThreshold"
      ORDER BY (v."stockOnHand" - v."stockReserved") ASC, p."name" ASC, v."sizeType" ASC
      LIMIT 5
    `),

    // 14. Review queue counts (unpublished & demo)
    prisma.$queryRaw<RawReviewQueueRow[]>(Prisma.sql`
      SELECT
        COUNT(*) FILTER (WHERE r."isPublished" = false)::int AS "hiddenReviewsCount",
        COUNT(*) FILTER (WHERE r."isDemo" = true)::int AS "demoReviewsCount"
      FROM "Review" r
    `),

    // 15. Daily Dhaka buckets for chart (deducts positive REFUNDED rows per order
    // before splitting each order's totalBdt into paidBdt and pendingBdt)
    prisma.$queryRaw<RawDailyBucketRow[]>(Prisma.sql`
      WITH order_net_verified AS (
        SELECT
          p."orderId" AS order_id,
          GREATEST(
            0,
            COALESCE(SUM(p."amountBdt") FILTER (WHERE p."status" = 'VERIFIED'), 0)
            - COALESCE(SUM(p."amountBdt") FILTER (WHERE p."status" = 'REFUNDED'), 0)
          )::int AS net_verified_bdt
        FROM "Payment" p
        WHERE p."status" IN ('VERIFIED', 'REFUNDED')
        GROUP BY p."orderId"
      ),
      per_order AS (
        SELECT
          to_char((o."createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Asia/Dhaka', 'YYYY-MM-DD') AS date_dhaka,
          o."totalBdt"::int AS total_bdt,
          LEAST(o."totalBdt", COALESCE(onv.net_verified_bdt, 0))::int AS paid_bdt
        FROM "Order" o
        LEFT JOIN order_net_verified onv ON onv.order_id = o."id"
        WHERE o."status" NOT IN ('CANCELLED', 'RETURNED')
          AND o."createdAt" >= ${w.chartStartUtc}
          AND o."createdAt" < ${w.chartEndUtc}
      )
      SELECT
        date_dhaka AS "dateDhaka",
        COUNT(*)::int AS "orderCount",
        COALESCE(SUM(total_bdt), 0)::int AS "totalSalesBdt",
        COALESCE(SUM(paid_bdt), 0)::int AS "paidBdt",
        COALESCE(SUM(GREATEST(0, total_bdt - paid_bdt)), 0)::int AS "pendingBdt"
      FROM per_order
      GROUP BY date_dhaka
      ORDER BY date_dhaka ASC
    `),

    // 16. Latest 10 orders for Recent Orders table
    prisma.order.findMany({
      orderBy: [{ createdAt: "desc" }, { id: "asc" }],
      take: 10,
      select: {
        id: true,
        orderNumber: true,
        channel: true,
        status: true,
        deliveryArea: true,
        shippingName: true,
        totalBdt: true,
        createdAt: true,
        customer: { select: { name: true } },
        payments: { select: { status: true, amountBdt: true } },
        _count: { select: { items: true } },
      },
    }),
  ]);

  const salesAgg = salesRows[0] ?? {
    totalSalesBdt: 0,
    productRevenueBdt: 0,
    deliveryChargedBdt: 0,
    orderCount: 0,
    storefrontBdt: 0,
    socialBdt: 0,
    quickSaleBdt: 0,
  };

  const byStatus: Record<OrderStatus, number> = {
    NEW: 0,
    CONFIRMED: 0,
    PACKED: 0,
    SENT_TO_PATHAO: 0,
    DELIVERED: 0,
    CANCELLED: 0,
    RETURNED: 0,
  };
  for (const row of statusRows) {
    if (ALL_ORDER_STATUSES.includes(row.status)) {
      byStatus[row.status] = row.count;
    }
  }

  const priorPeriodSalesBdt =
    w.priorStartUtc && w.priorEndUtc
      ? (priorSalesRows[0]?.priorSalesBdt ?? 0)
      : null;

  const salesChangePct =
    priorPeriodSalesBdt !== null && priorPeriodSalesBdt > 0
      ? Math.round(
          ((salesAgg.totalSalesBdt - priorPeriodSalesBdt) /
            priorPeriodSalesBdt) *
            1000,
        ) / 10
      : null;

  const todayAgg = todayRows[0] ?? {
    ordersCount: 0,
    yesterdayOrdersCount: 0,
    salesBdt: 0,
  };

  const cashAgg = cashPaymentRows[0] ?? {
    verifiedCollectedBdt: 0,
    refundedBdt: 0,
    codSettledInRangeBdt: 0,
  };

  const expensesAgg = expensesAggRows[0] ?? {
    expensesTotalBdt: 0,
    partnerPersonalExpensesBdt: 0,
    businessCashExpensesBdt: 0,
  };

  const netCollectedCashBdt =
    cashAgg.verifiedCollectedBdt - cashAgg.refundedBdt;
  const netCashProfitBdt = netCollectedCashBdt - expensesAgg.expensesTotalBdt;

  const grossMarginAgg = grossMarginRows[0] ?? {
    costedOrderCount: 0,
    uncostedOrderCount: 0,
    costedRevenueBdt: 0,
    costedCogsBdt: 0,
  };

  const duesAgg = duesAndPendingRows[0] ?? {
    dueFromCourierBdt: 0,
    dueFromCourierCount: 0,
    dueFromCustomerBdt: 0,
    dueFromCustomerCount: 0,
    customersWithDueCount: 0,
    pendingVerificationPaymentsCount: 0,
    pendingVerificationBdt: 0,
  };

  const orderQueueAgg = orderQueueRows[0] ?? {
    newOrdersCount: 0,
    confirmedOrdersCount: 0,
    packedOrdersCount: 0,
    inTransitOrdersCount: 0,
  };

  const lowStockCount = lowStockCountRows[0]?.lowStockCount ?? 0;

  const reviewQueueAgg = reviewQueueRows[0] ?? {
    hiddenReviewsCount: 0,
    demoReviewsCount: 0,
  };

  // Zero-fill continuous Asia/Dhaka daily series from chartFromDhaka..chartToDhaka
  const bucketByDate = new Map<string, RawDailyBucketRow>();
  for (const row of dailyBucketRows) {
    bucketByDate.set(row.dateDhaka, row);
  }

  const allChartDates: string[] = [];
  let cursor = w.chartFromDhaka;
  while (cursor <= w.chartToDhaka && allChartDates.length < 62) {
    allChartDates.push(cursor);
    cursor = addDaysToYmd(cursor, 1);
  }

  const isShortChart = allChartDates.length <= 7;
  const dailySeries = allChartDates.map((dateDhaka) => {
    const bucket = bucketByDate.get(dateDhaka);
    return {
      dateDhaka,
      label: formatBucketLabel(dateDhaka, isShortChart),
      orderCount: bucket?.orderCount ?? 0,
      totalSalesBdt: bucket?.totalSalesBdt ?? 0,
      paidBdt: bucket?.paidBdt ?? 0,
      pendingBdt: bucket?.pendingBdt ?? 0,
    };
  });

  const partners = partnerCashRows.map((row) => ({
    partnerId: row.partnerId,
    partnerName: row.partnerName,
    verifiedCollectedBdt: row.verifiedCollectedBdt,
    refundedOutBdt: row.refundedOutBdt,
    businessCashExpensesBdt: row.businessCashExpensesBdt,
    netBusinessCashHeldBdt:
      row.verifiedCollectedBdt -
      row.refundedOutBdt -
      row.businessCashExpensesBdt,
    partnerPersonalExpensesBdt: row.partnerPersonalExpensesBdt,
  }));

  const recentOrders = recentOrderRecords.map((order) => ({
    id: order.id,
    orderNumber: order.orderNumber,
    customerName:
      order.shippingName?.trim() ||
      order.customer?.name?.trim() ||
      "Walk-in customer",
    channel: order.channel,
    status: order.status,
    deliveryArea: order.deliveryArea,
    totalBdt: order.totalBdt,
    paymentStatus: deriveOrderPaymentStatus(order.totalBdt, order.payments),
    itemCount: order._count.items,
    createdAt: order.createdAt.toISOString(),
  }));

  return {
    range,
    period: {
      fromDhaka: w.fromDhaka,
      toDhaka: w.toDhaka,
      todayDhaka: w.todayDhaka,
      chartFromDhaka: w.chartFromDhaka,
      chartToDhaka: w.chartToDhaka,
    },
    sales: {
      totalSalesBdt: salesAgg.totalSalesBdt,
      productRevenueBdt: salesAgg.productRevenueBdt,
      deliveryChargedBdt: salesAgg.deliveryChargedBdt,
      orderCount: salesAgg.orderCount,
      priorPeriodSalesBdt,
      salesChangePct,
      channels: {
        storefrontBdt: salesAgg.storefrontBdt,
        socialBdt: salesAgg.socialBdt,
        quickSaleBdt: salesAgg.quickSaleBdt,
      },
      byStatus,
    },
    today: {
      ordersCount: todayAgg.ordersCount,
      yesterdayOrdersCount: todayAgg.yesterdayOrdersCount,
      salesBdt: todayAgg.salesBdt,
    },
    cashFlow: {
      verifiedCollectedBdt: cashAgg.verifiedCollectedBdt,
      refundedBdt: cashAgg.refundedBdt,
      netCollectedCashBdt,
      expensesTotalBdt: expensesAgg.expensesTotalBdt,
      partnerPersonalExpensesBdt: expensesAgg.partnerPersonalExpensesBdt,
      businessCashExpensesBdt: expensesAgg.businessCashExpensesBdt,
      netCashProfitBdt,
      expensesByCategory: expenseCategoryRows.map((row) => ({
        category: row.category,
        totalBdt: row.totalBdt,
        count: row.count,
      })),
      grossMargin: {
        costedOrderCount: grossMarginAgg.costedOrderCount,
        uncostedOrderCount: grossMarginAgg.uncostedOrderCount,
        costedRevenueBdt: grossMarginAgg.costedRevenueBdt,
        costedCogsBdt: grossMarginAgg.costedCogsBdt,
        grossMarginBdt:
          grossMarginAgg.costedRevenueBdt - grossMarginAgg.costedCogsBdt,
      },
    },
    dues: {
      dueFromCourierBdt: duesAgg.dueFromCourierBdt,
      dueFromCourierCount: duesAgg.dueFromCourierCount,
      codSettledInRangeBdt: cashAgg.codSettledInRangeBdt,
      dueFromCustomerBdt: duesAgg.dueFromCustomerBdt,
      dueFromCustomerCount: duesAgg.dueFromCustomerCount,
      customersWithDueCount: duesAgg.customersWithDueCount,
    },
    partners,
    actionQueue: {
      pendingVerificationPaymentsCount:
        duesAgg.pendingVerificationPaymentsCount,
      pendingVerificationBdt: duesAgg.pendingVerificationBdt,
      newOrdersCount: orderQueueAgg.newOrdersCount,
      confirmedOrdersCount: orderQueueAgg.confirmedOrdersCount,
      packedOrdersCount: orderQueueAgg.packedOrdersCount,
      inTransitOrdersCount: orderQueueAgg.inTransitOrdersCount,
      pendingDeliveriesCount:
        orderQueueAgg.confirmedOrdersCount +
        orderQueueAgg.packedOrdersCount +
        orderQueueAgg.inTransitOrdersCount,
      lowStockCount,
      lowStockPreview: lowStockPreviewRows,
      hiddenReviewsCount: reviewQueueAgg.hiddenReviewsCount,
      demoReviewsCount: reviewQueueAgg.demoReviewsCount,
    },
    dailySeries,
    recentOrders,
  };
}
