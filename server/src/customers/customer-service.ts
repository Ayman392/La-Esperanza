import {
  Prisma,
  type DeliveryArea,
  type OrderChannel,
  type OrderStatus,
  type PaymentMethod,
  type PaymentPurpose,
  type PaymentStatus,
} from "../generated/prisma/client.js";
import { tryNormalizeBdPhone } from "../lib/normalize.js";
import { prisma } from "../db/prisma.js";
import type { DerivedPaymentStatus } from "../orders/order-service.js";
import {
  escapeIlikePattern,
  type AdminListCustomersQuery,
  type AdminUpdateCustomerInput,
  type CustomerListSort,
} from "./customer-schemas.js";

export class CustomerDomainError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "CustomerDomainError";
    this.status = status;
    this.code = code;
  }
}

export interface AdminCustomerListItemDto {
  id: string;
  name: string;
  phone: string;
  email: string | null;
  defaultAddress: string | null;
  defaultArea: DeliveryArea | null;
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

export interface AdminCustomersListSummaryDto {
  totalCustomers: number;
  repeatCustomers: number;
  customersWithDue: number;
  totalDueFromCustomersBdt: number;
}

export interface AdminCustomersListResponseDto {
  items: AdminCustomerListItemDto[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  summary: AdminCustomersListSummaryDto;
}

export interface AdminCustomerOpenDueDto {
  paymentId: string;
  orderId: string;
  orderNumber: string;
  orderStatus: OrderStatus;
  orderTotalBdt: number;
  amountBdt: number;
  method: PaymentMethod;
  purpose: PaymentPurpose;
  notes: string | null;
  createdAt: string;
}

export interface AdminCustomerOrderSummaryDto {
  id: string;
  orderNumber: string;
  status: OrderStatus;
  channel: OrderChannel;
  deliveryArea: DeliveryArea;
  totalBdt: number;
  paymentStatus: DerivedPaymentStatus;
  dueFromCustomerBdt: number;
  itemCount: number;
  createdAt: string;
}

export interface AdminCustomerAuditLogDto {
  id: string;
  action: string;
  actorName: string | null;
  beforeData: unknown;
  afterData: unknown;
  createdAt: string;
}

export interface AdminCustomerDetailDto {
  id: string;
  name: string;
  phone: string;
  email: string | null;
  defaultAddress: string | null;
  defaultArea: DeliveryArea | null;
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
  openDues: AdminCustomerOpenDueDto[];
  orders: AdminCustomerOrderSummaryDto[];
  ordersLimit: number;
  auditLogs: AdminCustomerAuditLogDto[];
}

const CUSTOMER_ORDERS_HISTORY_LIMIT = 50;

function computeOrderPaymentDigest(
  totalBdt: number,
  payments: ReadonlyArray<{ status: PaymentStatus; amountBdt: number }>,
): { overallStatus: DerivedPaymentStatus; dueFromCustomerBdt: number } {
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

  let overallStatus: DerivedPaymentStatus;
  if (refundedBdt > 0 && paidBdt <= refundedBdt) {
    overallStatus = "REFUNDED";
  } else if (pendingVerificationBdt > 0) {
    overallStatus = "PENDING_VERIFICATION";
  } else if (paidBdt >= totalBdt && totalBdt > 0) {
    overallStatus = "PAID";
  } else if (dueFromCustomerBdt > 0) {
    overallStatus = "DUE_FROM_CUSTOMER";
  } else if (dueFromCourierBdt > 0) {
    overallStatus = "DUE_FROM_COURIER";
  } else if (paidBdt > 0) {
    overallStatus = "PARTIALLY_PAID";
  } else {
    overallStatus = "UNPAID";
  }

  return { overallStatus, dueFromCustomerBdt };
}

function getCustomerOrderBySql(sort: CustomerListSort): Prisma.Sql {
  switch (sort) {
    case "LAST_ORDER_DESC":
      return Prisma.sql`ORDER BY os.last_order_at DESC NULLS LAST, c."createdAt" DESC, c."id" ASC`;
    case "TOTAL_SPENT_DESC":
      return Prisma.sql`ORDER BY COALESCE(os.total_spent_bdt, 0) DESC, os.last_order_at DESC NULLS LAST, c."id" ASC`;
    case "DUE_DESC":
      return Prisma.sql`ORDER BY COALESCE(ps.due_balance_bdt, 0) DESC, os.last_order_at DESC NULLS LAST, c."id" ASC`;
    case "ORDERS_DESC":
      return Prisma.sql`ORDER BY COALESCE(os.active_order_count, 0) DESC, COALESCE(os.total_spent_bdt, 0) DESC, c."id" ASC`;
    case "CREATED_DESC":
      return Prisma.sql`ORDER BY c."createdAt" DESC, c."id" ASC`;
  }
}

interface RawCustomerListRow {
  id: string;
  name: string;
  phone: string;
  email: string | null;
  defaultAddress: string | null;
  defaultArea: DeliveryArea | null;
  notes: string | null;
  orderCount: number;
  totalOrdersCount: number;
  totalSpentBdt: number;
  dueBalanceBdt: number;
  openDueCount: number;
  lastOrderAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

interface RawCountRow {
  total: number;
}

interface RawGlobalSummaryRow {
  totalCustomers: number;
  repeatCustomers: number;
  customersWithDue: number;
  totalDueFromCustomersBdt: number;
}

interface RawCustomerStatsRow {
  orderCount: number;
  totalOrdersCount: number;
  cancelledCount: number;
  returnedCount: number;
  totalSpentBdt: number;
  verifiedPaidBdt: number;
  refundedBdt: number;
  dueBalanceBdt: number;
  openDueCount: number;
  lastOrderAt: Date | null;
}

export async function listAdminCustomers(
  query: AdminListCustomersQuery,
): Promise<AdminCustomersListResponseDto> {
  const conditions: Prisma.Sql[] = [];

  if (query.q) {
    const escaped = escapeIlikePattern(query.q);
    const likePattern = `%${escaped}%`;
    const normalizedPhone = tryNormalizeBdPhone(query.q);
    const looksLikePhoneQuery = /^[\d\s+\-()]+$/.test(query.q);
    const digitsOnly = looksLikePhoneQuery
      ? query.q.replace(/\D/g, "").replace(/^(?:00)?88(?=01)/, "")
      : "";

    const searchClauses: Prisma.Sql[] = [
      Prisma.sql`c."name" ILIKE ${likePattern} ESCAPE '\\'`,
      Prisma.sql`u."email" ILIKE ${likePattern} ESCAPE '\\'`,
      Prisma.sql`c."phone" ILIKE ${likePattern} ESCAPE '\\'`,
    ];

    if (normalizedPhone) {
      searchClauses.push(Prisma.sql`c."phone" = ${normalizedPhone}`);
    } else if (digitsOnly.length >= 3) {
      const digitsPattern = `%${escapeIlikePattern(digitsOnly)}%`;
      searchClauses.push(
        Prisma.sql`c."phone" ILIKE ${digitsPattern} ESCAPE '\\'`,
      );
    }

    conditions.push(Prisma.sql`(${Prisma.join(searchClauses, " OR ")})`);
  }

  if (query.area !== "ALL") {
    conditions.push(
      Prisma.sql`c."defaultArea" = ${query.area}::"DeliveryArea"`,
    );
  }

  if (query.filter === "HAS_DUE") {
    conditions.push(Prisma.sql`COALESCE(ps.due_balance_bdt, 0) > 0`);
  } else if (query.filter === "REPEAT") {
    conditions.push(Prisma.sql`COALESCE(os.active_order_count, 0) >= 2`);
  }

  const whereSql =
    conditions.length > 0
      ? Prisma.sql`WHERE ${Prisma.join(conditions, " AND ")}`
      : Prisma.empty;

  const orderBySql = getCustomerOrderBySql(query.sort);
  const offset = (query.page - 1) * query.pageSize;

  const baseCteSql = Prisma.sql`
    WITH order_stats AS (
      SELECT
        o."customerId" AS customer_id,
        COUNT(*) FILTER (WHERE o."status" NOT IN ('CANCELLED', 'RETURNED'))::int AS active_order_count,
        COUNT(*)::int AS total_orders_count,
        COALESCE(
          SUM(o."totalBdt") FILTER (WHERE o."status" NOT IN ('CANCELLED', 'RETURNED')),
          0
        )::int AS total_spent_bdt,
        MAX(o."createdAt") AS last_order_at
      FROM "Order" o
      WHERE o."customerId" IS NOT NULL
      GROUP BY o."customerId"
    ),
    payment_stats AS (
      SELECT
        o."customerId" AS customer_id,
        COALESCE(
          SUM(p."amountBdt") FILTER (
            WHERE p."status" = 'DUE_FROM_CUSTOMER' AND o."status" <> 'CANCELLED'
          ),
          0
        )::int AS due_balance_bdt,
        COUNT(*) FILTER (
          WHERE p."status" = 'DUE_FROM_CUSTOMER' AND o."status" <> 'CANCELLED'
        )::int AS open_due_count
      FROM "Order" o
      JOIN "Payment" p ON p."orderId" = o."id"
      WHERE o."customerId" IS NOT NULL
      GROUP BY o."customerId"
    )
  `;

  const [countRows, itemRows, summaryRows] = await Promise.all([
    prisma.$queryRaw<RawCountRow[]>(Prisma.sql`
      ${baseCteSql}
      SELECT COUNT(*)::int AS total
      FROM "Customer" c
      LEFT JOIN "User" u ON u."id" = c."userId"
      LEFT JOIN order_stats os ON os.customer_id = c."id"
      LEFT JOIN payment_stats ps ON ps.customer_id = c."id"
      ${whereSql}
    `),
    prisma.$queryRaw<RawCustomerListRow[]>(Prisma.sql`
      ${baseCteSql}
      SELECT
        c."id" AS "id",
        c."name" AS "name",
        c."phone" AS "phone",
        u."email" AS "email",
        c."defaultAddress" AS "defaultAddress",
        c."defaultArea" AS "defaultArea",
        c."notes" AS "notes",
        COALESCE(os.active_order_count, 0)::int AS "orderCount",
        COALESCE(os.total_orders_count, 0)::int AS "totalOrdersCount",
        COALESCE(os.total_spent_bdt, 0)::int AS "totalSpentBdt",
        COALESCE(ps.due_balance_bdt, 0)::int AS "dueBalanceBdt",
        COALESCE(ps.open_due_count, 0)::int AS "openDueCount",
        os.last_order_at AS "lastOrderAt",
        c."createdAt" AS "createdAt",
        c."updatedAt" AS "updatedAt"
      FROM "Customer" c
      LEFT JOIN "User" u ON u."id" = c."userId"
      LEFT JOIN order_stats os ON os.customer_id = c."id"
      LEFT JOIN payment_stats ps ON ps.customer_id = c."id"
      ${whereSql}
      ${orderBySql}
      LIMIT ${query.pageSize}
      OFFSET ${offset}
    `),
    prisma.$queryRaw<RawGlobalSummaryRow[]>(Prisma.sql`
      ${baseCteSql}
      SELECT
        COUNT(*)::int AS "totalCustomers",
        COUNT(*) FILTER (WHERE COALESCE(os.active_order_count, 0) >= 2)::int AS "repeatCustomers",
        COUNT(*) FILTER (WHERE COALESCE(ps.due_balance_bdt, 0) > 0)::int AS "customersWithDue",
        COALESCE(SUM(COALESCE(ps.due_balance_bdt, 0)), 0)::int AS "totalDueFromCustomersBdt"
      FROM "Customer" c
      LEFT JOIN order_stats os ON os.customer_id = c."id"
      LEFT JOIN payment_stats ps ON ps.customer_id = c."id"
    `),
  ]);

  const total = countRows[0]?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / query.pageSize));
  const summaryRow = summaryRows[0];

  return {
    items: itemRows.map((row) => ({
      id: row.id,
      name: row.name,
      phone: row.phone,
      email: row.email,
      defaultAddress: row.defaultAddress,
      defaultArea: row.defaultArea,
      notes: row.notes,
      orderCount: Number(row.orderCount),
      totalOrdersCount: Number(row.totalOrdersCount),
      totalSpentBdt: Number(row.totalSpentBdt),
      dueBalanceBdt: Number(row.dueBalanceBdt),
      openDueCount: Number(row.openDueCount),
      lastOrderAt: row.lastOrderAt ? row.lastOrderAt.toISOString() : null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    })),
    total,
    page: query.page,
    pageSize: query.pageSize,
    totalPages,
    summary: {
      totalCustomers: Number(summaryRow?.totalCustomers ?? 0),
      repeatCustomers: Number(summaryRow?.repeatCustomers ?? 0),
      customersWithDue: Number(summaryRow?.customersWithDue ?? 0),
      totalDueFromCustomersBdt: Number(
        summaryRow?.totalDueFromCustomersBdt ?? 0,
      ),
    },
  };
}

export async function getAdminCustomerDetail(
  customerId: string,
): Promise<AdminCustomerDetailDto> {
  const [customer, statsRows, openDuePayments, recentOrders, auditLogs] =
    await Promise.all([
      prisma.customer.findUnique({
        where: { id: customerId },
        include: {
          user: {
            select: { email: true },
          },
        },
      }),
      prisma.$queryRaw<RawCustomerStatsRow[]>(Prisma.sql`
        WITH order_agg AS (
          SELECT
            COUNT(*) FILTER (WHERE o."status" NOT IN ('CANCELLED', 'RETURNED'))::int AS order_count,
            COUNT(*)::int AS total_orders_count,
            COUNT(*) FILTER (WHERE o."status" = 'CANCELLED')::int AS cancelled_count,
            COUNT(*) FILTER (WHERE o."status" = 'RETURNED')::int AS returned_count,
            COALESCE(
              SUM(o."totalBdt") FILTER (WHERE o."status" NOT IN ('CANCELLED', 'RETURNED')),
              0
            )::int AS total_spent_bdt,
            MAX(o."createdAt") AS last_order_at
          FROM "Order" o
          WHERE o."customerId" = ${customerId}
        ),
        payment_agg AS (
          SELECT
            COALESCE(
              SUM(p."amountBdt") FILTER (WHERE p."status" = 'VERIFIED'),
              0
            )::int AS gross_verified_bdt,
            COALESCE(
              SUM(p."amountBdt") FILTER (WHERE p."status" = 'REFUNDED'),
              0
            )::int AS refunded_bdt,
            COALESCE(
              SUM(p."amountBdt") FILTER (
                WHERE p."status" = 'DUE_FROM_CUSTOMER' AND o."status" <> 'CANCELLED'
              ),
              0
            )::int AS due_balance_bdt,
            COUNT(*) FILTER (
              WHERE p."status" = 'DUE_FROM_CUSTOMER' AND o."status" <> 'CANCELLED'
            )::int AS open_due_count
          FROM "Order" o
          JOIN "Payment" p ON p."orderId" = o."id"
          WHERE o."customerId" = ${customerId}
        )
        SELECT
          oa.order_count AS "orderCount",
          oa.total_orders_count AS "totalOrdersCount",
          oa.cancelled_count AS "cancelledCount",
          oa.returned_count AS "returnedCount",
          oa.total_spent_bdt AS "totalSpentBdt",
          GREATEST(0, pa.gross_verified_bdt - pa.refunded_bdt)::int AS "verifiedPaidBdt",
          pa.refunded_bdt AS "refundedBdt",
          pa.due_balance_bdt AS "dueBalanceBdt",
          pa.open_due_count AS "openDueCount",
          oa.last_order_at AS "lastOrderAt"
        FROM order_agg oa
        CROSS JOIN payment_agg pa
      `),
      prisma.payment.findMany({
        where: {
          status: "DUE_FROM_CUSTOMER",
          order: {
            customerId,
            status: { not: "CANCELLED" },
          },
        },
        include: {
          order: {
            select: {
              id: true,
              orderNumber: true,
              status: true,
              totalBdt: true,
            },
          },
        },
        orderBy: { createdAt: "desc" },
      }),
      prisma.order.findMany({
        where: { customerId },
        orderBy: { createdAt: "desc" },
        take: CUSTOMER_ORDERS_HISTORY_LIMIT,
        select: {
          id: true,
          orderNumber: true,
          status: true,
          channel: true,
          deliveryArea: true,
          totalBdt: true,
          createdAt: true,
          items: {
            select: { quantity: true },
          },
          payments: {
            select: { status: true, amountBdt: true },
          },
        },
      }),
      prisma.auditLog.findMany({
        where: {
          entityType: "CUSTOMER",
          entityId: customerId,
        },
        orderBy: { createdAt: "desc" },
        take: 25,
        include: {
          actorUser: {
            select: { name: true },
          },
        },
      }),
    ]);

  if (!customer) {
    throw new CustomerDomainError(404, "CUSTOMER_NOT_FOUND", "Customer not found.");
  }

  const statsRow = statsRows[0];

  return {
    id: customer.id,
    name: customer.name,
    phone: customer.phone,
    email: customer.user?.email ?? null,
    defaultAddress: customer.defaultAddress,
    defaultArea: customer.defaultArea,
    notes: customer.notes,
    createdAt: customer.createdAt.toISOString(),
    updatedAt: customer.updatedAt.toISOString(),
    stats: {
      orderCount: Number(statsRow?.orderCount ?? 0),
      totalOrdersCount: Number(statsRow?.totalOrdersCount ?? 0),
      cancelledCount: Number(statsRow?.cancelledCount ?? 0),
      returnedCount: Number(statsRow?.returnedCount ?? 0),
      totalSpentBdt: Number(statsRow?.totalSpentBdt ?? 0),
      verifiedPaidBdt: Number(statsRow?.verifiedPaidBdt ?? 0),
      refundedBdt: Number(statsRow?.refundedBdt ?? 0),
      dueBalanceBdt: Number(statsRow?.dueBalanceBdt ?? 0),
      openDueCount: Number(statsRow?.openDueCount ?? 0),
      lastOrderAt: statsRow?.lastOrderAt
        ? statsRow.lastOrderAt.toISOString()
        : null,
    },
    openDues: openDuePayments.map((payment) => ({
      paymentId: payment.id,
      orderId: payment.order.id,
      orderNumber: payment.order.orderNumber,
      orderStatus: payment.order.status,
      orderTotalBdt: payment.order.totalBdt,
      amountBdt: payment.amountBdt,
      method: payment.method,
      purpose: payment.purpose,
      notes: payment.notes,
      createdAt: payment.createdAt.toISOString(),
    })),
    orders: recentOrders.map((order) => {
      const digest = computeOrderPaymentDigest(order.totalBdt, order.payments);
      const itemCount = order.items.reduce((sum, i) => sum + i.quantity, 0);
      return {
        id: order.id,
        orderNumber: order.orderNumber,
        status: order.status,
        channel: order.channel,
        deliveryArea: order.deliveryArea,
        totalBdt: order.totalBdt,
        paymentStatus: digest.overallStatus,
        dueFromCustomerBdt: digest.dueFromCustomerBdt,
        itemCount,
        createdAt: order.createdAt.toISOString(),
      };
    }),
    ordersLimit: CUSTOMER_ORDERS_HISTORY_LIMIT,
    auditLogs: auditLogs.map((log) => ({
      id: log.id,
      action: log.action,
      actorName: log.actorUser?.name ?? null,
      beforeData: log.beforeData,
      afterData: log.afterData,
      createdAt: log.createdAt.toISOString(),
    })),
  };
}

export async function updateAdminCustomer(
  customerId: string,
  input: AdminUpdateCustomerInput,
  actorUserId: string,
): Promise<AdminCustomerDetailDto> {
  try {
    await prisma.$transaction(async (tx) => {
      const existing = await tx.customer.findUnique({
        where: { id: customerId },
      });

      if (!existing) {
        throw new CustomerDomainError(
          404,
          "CUSTOMER_NOT_FOUND",
          "Customer not found.",
        );
      }

      const updateData: Prisma.CustomerUpdateInput = {};
      const beforeData: Record<string, string | null> = {};
      const afterData: Record<string, string | null> = {};

      if (input.name !== undefined && input.name !== existing.name) {
        updateData.name = input.name;
        beforeData.name = existing.name;
        afterData.name = input.name;
      }

      if (input.phone !== undefined && input.phone !== existing.phone) {
        updateData.phone = input.phone;
        beforeData.phone = existing.phone;
        afterData.phone = input.phone;
      }

      if (
        input.defaultAddress !== undefined &&
        input.defaultAddress !== existing.defaultAddress
      ) {
        updateData.defaultAddress = input.defaultAddress;
        beforeData.defaultAddress = existing.defaultAddress;
        afterData.defaultAddress = input.defaultAddress;
      }

      if (
        input.defaultArea !== undefined &&
        input.defaultArea !== existing.defaultArea
      ) {
        updateData.defaultArea = input.defaultArea;
        beforeData.defaultArea = existing.defaultArea;
        afterData.defaultArea = input.defaultArea;
      }

      if (input.notes !== undefined && input.notes !== existing.notes) {
        updateData.notes = input.notes;
        beforeData.notes = existing.notes;
        afterData.notes = input.notes;
      }

      if (Object.keys(afterData).length === 0) {
        return;
      }

      await tx.customer.update({
        where: { id: customerId },
        data: updateData,
      });

      await tx.auditLog.create({
        data: {
          actorUserId,
          entityType: "CUSTOMER",
          entityId: customerId,
          action: "CUSTOMER_UPDATED",
          beforeData,
          afterData,
        },
      });
    });
  } catch (err) {
    if (err instanceof CustomerDomainError) {
      throw err;
    }
    if (
      err instanceof Prisma.PrismaClientKnownRequestError &&
      err.code === "P2002"
    ) {
      throw new CustomerDomainError(
        409,
        "DUPLICATE_CUSTOMER_PHONE",
        "Another customer already uses this phone number.",
      );
    }
    throw err;
  }

  return getAdminCustomerDetail(customerId);
}
