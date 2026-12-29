import {
  Prisma,
  type ExpenseCategory,
  type ExpensePayerType,
} from "../generated/prisma/client.js";
import { prisma } from "../db/prisma.js";
import {
  EXPENSE_CATEGORY_VALUES,
  EXPENSE_PAYER_TYPE_VALUES,
  escapeIlikePattern,
  type AdminCreateExpenseInput,
  type AdminDeleteExpenseInput,
  type AdminListExpensesQuery,
  type AdminUpdateExpenseInput,
  type ExpenseListSort,
} from "./expense-schemas.js";

export class ExpenseDomainError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = "ExpenseDomainError";
    this.status = status;
    this.code = code;
  }
}

export interface AdminExpensePartnerOptionDto {
  id: string;
  name: string;
}

export interface AdminExpenseMetaResponseDto {
  availablePartners: AdminExpensePartnerOptionDto[];
  categories: readonly ExpenseCategory[];
  payerTypes: readonly ExpensePayerType[];
  defaultExpenseDate: string;
}

export interface AdminExpenseItemDto {
  id: string;
  expenseDate: string;
  expenseDateDhaka: string;
  category: ExpenseCategory;
  amountBdt: number;
  paidByType: ExpensePayerType;
  paidByUser: AdminExpensePartnerOptionDto;
  order: { id: string; orderNumber: string } | null;
  note: string | null;
  createdBy: AdminExpensePartnerOptionDto;
  createdAt: string;
  updatedAt: string;
}

export interface AdminExpenseCategoryBreakdownDto {
  category: ExpenseCategory;
  totalBdt: number;
  count: number;
}

export interface AdminExpensePartnerBreakdownDto {
  partnerId: string;
  partnerName: string;
  partnerPersonalBdt: number;
  businessCashBdt: number;
  totalBdt: number;
}

export interface AdminExpensesSummaryDto {
  filteredTotalBdt: number;
  filteredCount: number;
  allTimeTotalBdt: number;
  thisMonthTotalBdt: number;
  thisMonthFrom: string;
  thisMonthTo: string;
  partnerPersonalTotalBdt: number;
  businessCashTotalBdt: number;
  categoryBreakdown: AdminExpenseCategoryBreakdownDto[];
  partnerBreakdown: AdminExpensePartnerBreakdownDto[];
}

export interface AdminExpensesListResponseDto {
  items: AdminExpenseItemDto[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  summary: AdminExpensesSummaryDto;
  availablePartners: AdminExpensePartnerOptionDto[];
  defaultExpenseDate: string;
}

const DHAKA_YMD_FORMATTER = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Dhaka",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export function formatDateToDhakaYmd(date: Date): string {
  return DHAKA_YMD_FORMATTER.format(date);
}

/**
 * Anchors a YYYY-MM-DD Dhaka calendar date to 12:00:00+06:00 (06:00:00Z) so the
 * stored timestamp always lands unambiguously inside that Asia/Dhaka day.
 */
export function dhakaYmdToNoonDate(ymd: string): Date {
  return new Date(`${ymd}T12:00:00.000+06:00`);
}

export function dhakaYmdStartUtc(ymd: string): Date {
  return new Date(`${ymd}T00:00:00.000+06:00`);
}

export function dhakaYmdNextDayStartUtc(ymd: string): Date {
  const parts = ymd.split("-");
  const year = Number(parts[0]);
  const month = Number(parts[1]);
  const day = Number(parts[2]);
  const nextUtc = new Date(Date.UTC(year, month - 1, day + 1));
  const nextY = String(nextUtc.getUTCFullYear()).padStart(4, "0");
  const nextM = String(nextUtc.getUTCMonth() + 1).padStart(2, "0");
  const nextD = String(nextUtc.getUTCDate()).padStart(2, "0");
  return new Date(`${nextY}-${nextM}-${nextD}T00:00:00.000+06:00`);
}

export function getCurrentDhakaMonthBounds(now = new Date()): {
  monthStartUtc: Date;
  nextMonthStartUtc: Date;
  monthStartYmd: string;
  monthEndYmd: string;
} {
  const todayYmd = formatDateToDhakaYmd(now);
  const parts = todayYmd.split("-");
  const year = Number(parts[0]);
  const month = Number(parts[1]);

  const monthStr = String(month).padStart(2, "0");
  const monthStartYmd = `${year}-${monthStr}-01`;

  const lastDayOfMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const monthEndYmd = `${year}-${monthStr}-${String(lastDayOfMonth).padStart(2, "0")}`;

  const nextMonthYear = month === 12 ? year + 1 : year;
  const nextMonthNum = month === 12 ? 1 : month + 1;
  const nextMonthStartYmd = `${nextMonthYear}-${String(nextMonthNum).padStart(2, "0")}-01`;

  return {
    monthStartUtc: new Date(`${monthStartYmd}T00:00:00.000+06:00`),
    nextMonthStartUtc: new Date(`${nextMonthStartYmd}T00:00:00.000+06:00`),
    monthStartYmd,
    monthEndYmd,
  };
}

async function fetchActiveOwnerPartners(
  db: Prisma.TransactionClient | typeof prisma = prisma,
): Promise<AdminExpensePartnerOptionDto[]> {
  const rows = await db.user.findMany({
    where: { role: "OWNER", isActive: true },
    orderBy: { name: "asc" },
    select: { id: true, name: true },
  });
  return rows.map((u) => ({ id: u.id, name: u.name }));
}

async function requireActiveOwnerPartner(
  tx: Prisma.TransactionClient,
  partnerId: string,
): Promise<AdminExpensePartnerOptionDto> {
  const user = await tx.user.findUnique({
    where: { id: partnerId },
    select: { id: true, name: true, role: true, isActive: true },
  });

  if (!user || user.role !== "OWNER" || !user.isActive) {
    throw new ExpenseDomainError(
      400,
      "INVALID_PARTNER",
      "Selected partner must be an active Owner account.",
    );
  }

  return { id: user.id, name: user.name };
}

async function resolveOptionalOrderByNumber(
  tx: Prisma.TransactionClient,
  orderNumber: string | null,
): Promise<{ id: string; orderNumber: string } | null> {
  if (!orderNumber) return null;
  const order = await tx.order.findUnique({
    where: { orderNumber },
    select: { id: true, orderNumber: true },
  });
  if (!order) {
    throw new ExpenseDomainError(
      404,
      "ORDER_NOT_FOUND",
      `No order found with order number ${orderNumber}.`,
    );
  }
  return order;
}

const EXPENSE_INCLUDE = {
  paidByUser: { select: { id: true, name: true } },
  createdBy: { select: { id: true, name: true } },
  order: { select: { id: true, orderNumber: true } },
} as const;

type ExpenseWithRelations = Prisma.ExpenseGetPayload<{
  include: typeof EXPENSE_INCLUDE;
}>;

function serializeExpense(row: ExpenseWithRelations): AdminExpenseItemDto {
  return {
    id: row.id,
    expenseDate: row.expenseDate.toISOString(),
    expenseDateDhaka: formatDateToDhakaYmd(row.expenseDate),
    category: row.category,
    amountBdt: row.amountBdt,
    paidByType: row.paidByType,
    paidByUser: {
      id: row.paidByUser.id,
      name: row.paidByUser.name,
    },
    order: row.order
      ? { id: row.order.id, orderNumber: row.order.orderNumber }
      : null,
    note: row.note,
    createdBy: {
      id: row.createdBy.id,
      name: row.createdBy.name,
    },
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function getExpenseOrderBySql(sort: ExpenseListSort): Prisma.Sql {
  switch (sort) {
    case "DATE_DESC":
      return Prisma.sql`ORDER BY e."expenseDate" DESC, e."createdAt" DESC, e."id" ASC`;
    case "DATE_ASC":
      return Prisma.sql`ORDER BY e."expenseDate" ASC, e."createdAt" ASC, e."id" ASC`;
    case "AMOUNT_DESC":
      return Prisma.sql`ORDER BY e."amountBdt" DESC, e."expenseDate" DESC, e."id" ASC`;
    case "AMOUNT_ASC":
      return Prisma.sql`ORDER BY e."amountBdt" ASC, e."expenseDate" DESC, e."id" ASC`;
    case "CREATED_DESC":
      return Prisma.sql`ORDER BY e."createdAt" DESC, e."id" ASC`;
  }
}

export async function getAdminExpensesMeta(): Promise<AdminExpenseMetaResponseDto> {
  const availablePartners = await fetchActiveOwnerPartners();
  return {
    availablePartners,
    categories: EXPENSE_CATEGORY_VALUES,
    payerTypes: EXPENSE_PAYER_TYPE_VALUES,
    defaultExpenseDate: formatDateToDhakaYmd(new Date()),
  };
}

interface RawExpenseRow {
  id: string;
  expenseDate: Date;
  category: ExpenseCategory;
  amountBdt: number;
  paidByType: ExpensePayerType;
  paidByUserId: string;
  paidByUserName: string;
  orderId: string | null;
  orderNumber: string | null;
  note: string | null;
  createdById: string;
  createdByName: string;
  createdAt: Date;
  updatedAt: Date;
}

interface RawFilteredAggRow {
  filteredCount: number;
  filteredTotalBdt: number;
  partnerPersonalTotalBdt: number;
  businessCashTotalBdt: number;
}

interface RawGlobalAggRow {
  allTimeTotalBdt: number;
  thisMonthTotalBdt: number;
}

interface RawCategoryRow {
  category: ExpenseCategory;
  totalBdt: number;
  count: number;
}

interface RawPartnerRow {
  partnerId: string;
  partnerName: string;
  partnerPersonalBdt: number;
  businessCashBdt: number;
  totalBdt: number;
}

export async function listAdminExpenses(
  query: AdminListExpensesQuery,
): Promise<AdminExpensesListResponseDto> {
  const conditions: Prisma.Sql[] = [];

  if (query.q) {
    const escaped = escapeIlikePattern(query.q);
    const likePattern = `%${escaped}%`;
    conditions.push(
      Prisma.sql`(
        e."note" ILIKE ${likePattern} ESCAPE '\\'
        OR o."orderNumber" ILIKE ${likePattern} ESCAPE '\\'
        OR payer."name" ILIKE ${likePattern} ESCAPE '\\'
      )`,
    );
  }

  if (query.category !== "ALL") {
    conditions.push(
      Prisma.sql`e."category" = ${query.category}::"ExpenseCategory"`,
    );
  }

  if (query.paidByType !== "ALL") {
    conditions.push(
      Prisma.sql`e."paidByType" = ${query.paidByType}::"ExpensePayerType"`,
    );
  }

  if (query.paidByUserId !== "ALL") {
    conditions.push(Prisma.sql`e."paidByUserId" = ${query.paidByUserId}`);
  }

  if (query.from) {
    const startUtc = dhakaYmdStartUtc(query.from);
    conditions.push(Prisma.sql`e."expenseDate" >= ${startUtc}`);
  }

  if (query.to) {
    const nextDayStartUtc = dhakaYmdNextDayStartUtc(query.to);
    conditions.push(Prisma.sql`e."expenseDate" < ${nextDayStartUtc}`);
  }

  const whereSql =
    conditions.length > 0
      ? Prisma.sql`WHERE ${Prisma.join(conditions, " AND ")}`
      : Prisma.empty;

  const orderBySql = getExpenseOrderBySql(query.sort);
  const offset = (query.page - 1) * query.pageSize;
  const now = new Date();
  const { monthStartUtc, nextMonthStartUtc, monthStartYmd, monthEndYmd } =
    getCurrentDhakaMonthBounds(now);

  const [
    filteredAggRows,
    itemRows,
    globalAggRows,
    categoryRows,
    partnerRows,
    availablePartners,
  ] = await Promise.all([
    prisma.$queryRaw<RawFilteredAggRow[]>(Prisma.sql`
      SELECT
        COUNT(*)::int AS "filteredCount",
        COALESCE(SUM(e."amountBdt"), 0)::int AS "filteredTotalBdt",
        COALESCE(
          SUM(e."amountBdt") FILTER (WHERE e."paidByType" = 'PARTNER_PERSONAL'),
          0
        )::int AS "partnerPersonalTotalBdt",
        COALESCE(
          SUM(e."amountBdt") FILTER (WHERE e."paidByType" = 'BUSINESS_CASH'),
          0
        )::int AS "businessCashTotalBdt"
      FROM "Expense" e
      JOIN "User" payer ON payer."id" = e."paidByUserId"
      LEFT JOIN "Order" o ON o."id" = e."orderId"
      ${whereSql}
    `),
    prisma.$queryRaw<RawExpenseRow[]>(Prisma.sql`
      SELECT
        e."id" AS "id",
        e."expenseDate" AS "expenseDate",
        e."category" AS "category",
        e."amountBdt" AS "amountBdt",
        e."paidByType" AS "paidByType",
        payer."id" AS "paidByUserId",
        payer."name" AS "paidByUserName",
        o."id" AS "orderId",
        o."orderNumber" AS "orderNumber",
        e."note" AS "note",
        creator."id" AS "createdById",
        creator."name" AS "createdByName",
        e."createdAt" AS "createdAt",
        e."updatedAt" AS "updatedAt"
      FROM "Expense" e
      JOIN "User" payer ON payer."id" = e."paidByUserId"
      JOIN "User" creator ON creator."id" = e."createdById"
      LEFT JOIN "Order" o ON o."id" = e."orderId"
      ${whereSql}
      ${orderBySql}
      LIMIT ${query.pageSize}
      OFFSET ${offset}
    `),
    prisma.$queryRaw<RawGlobalAggRow[]>(Prisma.sql`
      SELECT
        COALESCE(SUM(e."amountBdt"), 0)::int AS "allTimeTotalBdt",
        COALESCE(
          SUM(e."amountBdt") FILTER (
            WHERE e."expenseDate" >= ${monthStartUtc}
              AND e."expenseDate" < ${nextMonthStartUtc}
          ),
          0
        )::int AS "thisMonthTotalBdt"
      FROM "Expense" e
    `),
    prisma.$queryRaw<RawCategoryRow[]>(Prisma.sql`
      SELECT
        e."category" AS "category",
        COALESCE(SUM(e."amountBdt"), 0)::int AS "totalBdt",
        COUNT(*)::int AS "count"
      FROM "Expense" e
      JOIN "User" payer ON payer."id" = e."paidByUserId"
      LEFT JOIN "Order" o ON o."id" = e."orderId"
      ${whereSql}
      GROUP BY e."category"
      ORDER BY SUM(e."amountBdt") DESC, e."category" ASC
    `),
    prisma.$queryRaw<RawPartnerRow[]>(Prisma.sql`
      SELECT
        payer."id" AS "partnerId",
        payer."name" AS "partnerName",
        COALESCE(
          SUM(e."amountBdt") FILTER (WHERE e."paidByType" = 'PARTNER_PERSONAL'),
          0
        )::int AS "partnerPersonalBdt",
        COALESCE(
          SUM(e."amountBdt") FILTER (WHERE e."paidByType" = 'BUSINESS_CASH'),
          0
        )::int AS "businessCashBdt",
        COALESCE(SUM(e."amountBdt"), 0)::int AS "totalBdt"
      FROM "Expense" e
      JOIN "User" payer ON payer."id" = e."paidByUserId"
      LEFT JOIN "Order" o ON o."id" = e."orderId"
      ${whereSql}
      GROUP BY payer."id", payer."name"
      ORDER BY SUM(e."amountBdt") DESC, payer."name" ASC
    `),
    fetchActiveOwnerPartners(),
  ]);

  const filteredAgg = filteredAggRows[0];
  const globalAgg = globalAggRows[0];
  const total = Number(filteredAgg?.filteredCount ?? 0);
  const totalPages = Math.max(1, Math.ceil(total / query.pageSize));

  return {
    items: itemRows.map((row) => ({
      id: row.id,
      expenseDate: row.expenseDate.toISOString(),
      expenseDateDhaka: formatDateToDhakaYmd(row.expenseDate),
      category: row.category,
      amountBdt: Number(row.amountBdt),
      paidByType: row.paidByType,
      paidByUser: {
        id: row.paidByUserId,
        name: row.paidByUserName,
      },
      order:
        row.orderId && row.orderNumber
          ? { id: row.orderId, orderNumber: row.orderNumber }
          : null,
      note: row.note,
      createdBy: {
        id: row.createdById,
        name: row.createdByName,
      },
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    })),
    total,
    page: query.page,
    pageSize: query.pageSize,
    totalPages,
    summary: {
      filteredTotalBdt: Number(filteredAgg?.filteredTotalBdt ?? 0),
      filteredCount: total,
      allTimeTotalBdt: Number(globalAgg?.allTimeTotalBdt ?? 0),
      thisMonthTotalBdt: Number(globalAgg?.thisMonthTotalBdt ?? 0),
      thisMonthFrom: monthStartYmd,
      thisMonthTo: monthEndYmd,
      partnerPersonalTotalBdt: Number(
        filteredAgg?.partnerPersonalTotalBdt ?? 0,
      ),
      businessCashTotalBdt: Number(filteredAgg?.businessCashTotalBdt ?? 0),
      categoryBreakdown: categoryRows.map((row) => ({
        category: row.category,
        totalBdt: Number(row.totalBdt),
        count: Number(row.count),
      })),
      partnerBreakdown: partnerRows.map((row) => ({
        partnerId: row.partnerId,
        partnerName: row.partnerName,
        partnerPersonalBdt: Number(row.partnerPersonalBdt),
        businessCashBdt: Number(row.businessCashBdt),
        totalBdt: Number(row.totalBdt),
      })),
    },
    availablePartners,
    defaultExpenseDate: formatDateToDhakaYmd(now),
  };
}

export async function createAdminExpense(
  input: AdminCreateExpenseInput,
  actorUserId: string,
): Promise<AdminExpenseItemDto> {
  const created = await prisma.$transaction(async (tx) => {
    const partner = await requireActiveOwnerPartner(tx, input.paidByUserId);
    const linkedOrder = await resolveOptionalOrderByNumber(
      tx,
      input.orderNumber,
    );
    const expenseDate = dhakaYmdToNoonDate(input.expenseDate);

    const row = await tx.expense.create({
      data: {
        expenseDate,
        category: input.category,
        amountBdt: input.amountBdt,
        paidByType: input.paidByType,
        paidByUserId: partner.id,
        orderId: linkedOrder?.id ?? null,
        note: input.note,
        createdById: actorUserId,
      },
      include: EXPENSE_INCLUDE,
    });

    await tx.auditLog.create({
      data: {
        actorUserId,
        entityType: "EXPENSE",
        entityId: row.id,
        action: "EXPENSE_CREATED",
        afterData: {
          expenseDateDhaka: input.expenseDate,
          category: row.category,
          amountBdt: row.amountBdt,
          paidByType: row.paidByType,
          paidByUserId: partner.id,
          paidByUserName: partner.name,
          orderId: linkedOrder?.id ?? null,
          orderNumber: linkedOrder?.orderNumber ?? null,
          note: row.note,
        },
      },
    });

    return row;
  });

  return serializeExpense(created);
}

export async function updateAdminExpense(
  expenseId: string,
  input: AdminUpdateExpenseInput,
  actorUserId: string,
): Promise<AdminExpenseItemDto> {
  const updated = await prisma.$transaction(async (tx) => {
    const existing = await tx.expense.findUnique({
      where: { id: expenseId },
      include: EXPENSE_INCLUDE,
    });

    if (!existing) {
      throw new ExpenseDomainError(
        404,
        "EXPENSE_NOT_FOUND",
        "Expense not found.",
      );
    }

    const updateData: Prisma.ExpenseUncheckedUpdateInput = {};
    const beforeData: Record<string, string | number | null> = {};
    const afterData: Record<string, string | number | null> = {};

    const existingDateDhaka = formatDateToDhakaYmd(existing.expenseDate);
    if (
      input.expenseDate !== undefined &&
      input.expenseDate !== existingDateDhaka
    ) {
      updateData.expenseDate = dhakaYmdToNoonDate(input.expenseDate);
      beforeData.expenseDateDhaka = existingDateDhaka;
      afterData.expenseDateDhaka = input.expenseDate;
    }

    if (input.category !== undefined && input.category !== existing.category) {
      updateData.category = input.category;
      beforeData.category = existing.category;
      afterData.category = input.category;
    }

    if (
      input.amountBdt !== undefined &&
      input.amountBdt !== existing.amountBdt
    ) {
      updateData.amountBdt = input.amountBdt;
      beforeData.amountBdt = existing.amountBdt;
      afterData.amountBdt = input.amountBdt;
    }

    if (
      input.paidByType !== undefined &&
      input.paidByType !== existing.paidByType
    ) {
      updateData.paidByType = input.paidByType;
      beforeData.paidByType = existing.paidByType;
      afterData.paidByType = input.paidByType;
    }

    if (
      input.paidByUserId !== undefined &&
      input.paidByUserId !== existing.paidByUserId
    ) {
      const nextPartner = await requireActiveOwnerPartner(
        tx,
        input.paidByUserId,
      );
      updateData.paidByUserId = nextPartner.id;
      beforeData.paidByUserId = existing.paidByUserId;
      beforeData.paidByUserName = existing.paidByUser.name;
      afterData.paidByUserId = nextPartner.id;
      afterData.paidByUserName = nextPartner.name;
    }

    if (input.orderNumber !== undefined) {
      const existingOrderNumber = existing.order?.orderNumber ?? null;
      if (input.orderNumber !== existingOrderNumber) {
        const nextOrder = await resolveOptionalOrderByNumber(
          tx,
          input.orderNumber,
        );
        updateData.orderId = nextOrder?.id ?? null;
        beforeData.orderId = existing.orderId;
        beforeData.orderNumber = existingOrderNumber;
        afterData.orderId = nextOrder?.id ?? null;
        afterData.orderNumber = nextOrder?.orderNumber ?? null;
      }
    }

    if (input.note !== undefined && input.note !== existing.note) {
      updateData.note = input.note;
      beforeData.note = existing.note;
      afterData.note = input.note;
    }

    if (Object.keys(afterData).length === 0) {
      return existing;
    }

    const row = await tx.expense.update({
      where: { id: expenseId },
      data: updateData,
      include: EXPENSE_INCLUDE,
    });

    await tx.auditLog.create({
      data: {
        actorUserId,
        entityType: "EXPENSE",
        entityId: row.id,
        action: "EXPENSE_UPDATED",
        beforeData,
        afterData,
      },
    });

    return row;
  });

  return serializeExpense(updated);
}

export async function deleteAdminExpense(
  expenseId: string,
  input: AdminDeleteExpenseInput,
  actorUserId: string,
): Promise<{ deletedId: string }> {
  await prisma.$transaction(async (tx) => {
    const existing = await tx.expense.findUnique({
      where: { id: expenseId },
      include: EXPENSE_INCLUDE,
    });

    if (!existing) {
      throw new ExpenseDomainError(
        404,
        "EXPENSE_NOT_FOUND",
        "Expense not found.",
      );
    }

    const snapshot = {
      id: existing.id,
      expenseDate: existing.expenseDate.toISOString(),
      expenseDateDhaka: formatDateToDhakaYmd(existing.expenseDate),
      category: existing.category,
      amountBdt: existing.amountBdt,
      paidByType: existing.paidByType,
      paidByUserId: existing.paidByUserId,
      paidByUserName: existing.paidByUser.name,
      orderId: existing.orderId,
      orderNumber: existing.order?.orderNumber ?? null,
      note: existing.note,
      createdById: existing.createdById,
      createdByName: existing.createdBy.name,
      reason: input.reason,
    };

    await tx.auditLog.create({
      data: {
        actorUserId,
        entityType: "EXPENSE",
        entityId: existing.id,
        action: "EXPENSE_DELETED",
        beforeData: snapshot,
        reason: input.reason,
      },
    });

    await tx.expense.delete({
      where: { id: existing.id },
    });
  });

  return { deletedId: expenseId };
}
