import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { configureTestDatabaseEnv } from "../../auth/__tests__/test-env.js";

// Bind Prisma strictly to TEST_DATABASE_URL before importing app / prisma
configureTestDatabaseEnv();

const { hashPassword } = await import("better-auth/crypto");
const { createApp } = await import("../../app.js");
const { disconnectPrisma, prisma } = await import("../../db/prisma.js");

const TEST_ORIGIN = process.env.CLIENT_ORIGIN ?? "http://localhost:3000";
const TEST_PASSWORD = "Strong-Expenses-Test-Pass-2026!";

function toCookieHeader(res: request.Response): string {
  const header = res.headers["set-cookie"];
  if (!header) return "";
  const list = Array.isArray(header) ? header : [header];
  return list
    .map((cookie) => cookie.split(";")[0] ?? "")
    .filter(Boolean)
    .join("; ");
}

describe("Admin Expenses API (/api/admin/expenses)", () => {
  const runId = randomUUID().slice(0, 8);
  const createdUserIds: string[] = [];
  const createdCustomerIds: string[] = [];
  const createdOrderIds: string[] = [];
  const createdExpenseIds: string[] = [];

  const app = createApp({ trustProxyHops: 1 });

  let owner1Cookie = "";
  let owner1Id = "";
  let owner2Id = "";
  let inactiveOwnerId = "";
  let memberCookie = "";
  let memberId = "";
  let no2faCookie = "";

  let linkedOrderId = "";
  let linkedOrderNumber = "";

  async function seedUserAndLogin(opts: {
    prefix: string;
    role: "OWNER" | "MEMBER";
    isActive?: boolean;
    enable2faAfterLogin?: boolean;
    skipLogin?: boolean;
  }) {
    const email = `exp-${opts.prefix}-${runId}@la-esperanza.test`;
    const passwordHash = await hashPassword(TEST_PASSWORD);

    const user = await prisma.user.create({
      data: {
        email,
        emailVerified: true,
        name: `Exp ${opts.prefix} ${runId}`,
        role: opts.role,
        isActive: opts.isActive ?? true,
        twoFactorEnabled: false,
      },
    });
    await prisma.account.create({
      data: {
        userId: user.id,
        accountId: user.id,
        providerId: "credential",
        password: passwordHash,
      },
    });
    createdUserIds.push(user.id);

    if (opts.skipLogin) {
      return { user, cookie: "" };
    }

    const loginRes = await request(app)
      .post("/api/auth/sign-in/email")
      .set("Origin", TEST_ORIGIN)
      .set("X-Forwarded-For", `10.98.0.${createdUserIds.length + 1}`)
      .send({ email, password: TEST_PASSWORD });

    expect(loginRes.status).toBe(200);
    const cookie = toCookieHeader(loginRes);

    if (opts.enable2faAfterLogin) {
      await prisma.user.update({
        where: { id: user.id },
        data: { twoFactorEnabled: true },
      });
    }

    return { user, cookie };
  }

  beforeAll(async () => {
    const owner1 = await seedUserAndLogin({
      prefix: "owner1",
      role: "OWNER",
      enable2faAfterLogin: true,
    });
    owner1Cookie = owner1.cookie;
    owner1Id = owner1.user.id;

    const owner2 = await seedUserAndLogin({
      prefix: "owner2",
      role: "OWNER",
      skipLogin: true,
    });
    owner2Id = owner2.user.id;

    const inactiveOwner = await seedUserAndLogin({
      prefix: "inactive",
      role: "OWNER",
      isActive: false,
      skipLogin: true,
    });
    inactiveOwnerId = inactiveOwner.user.id;

    const member = await seedUserAndLogin({
      prefix: "member",
      role: "MEMBER",
    });
    memberCookie = member.cookie;
    memberId = member.user.id;

    const no2fa = await seedUserAndLogin({
      prefix: "no2fa",
      role: "OWNER",
      enable2faAfterLogin: false,
    });
    no2faCookie = no2fa.cookie;

    const phoneSeed = Number.parseInt(runId.replace(/[^0-9]/g, "") || "5100", 10);
    const linkedCustomerPhone = `018${String(phoneSeed).padStart(8, "0").slice(-8)}`;
    const linkedCustomer = await prisma.customer.create({
      data: {
        name: `Expense Link Customer ${runId}`,
        phone: linkedCustomerPhone,
        defaultAddress: "Dhanmondi, Dhaka",
        defaultArea: "INSIDE_DHAKA",
      },
    });
    createdCustomerIds.push(linkedCustomer.id);

    linkedOrderNumber = `LE-EXP-${runId.toUpperCase()}`;
    const order = await prisma.order.create({
      data: {
        orderNumber: linkedOrderNumber,
        customerId: linkedCustomer.id,
        channel: "WEBSITE",
        status: "CONFIRMED",
        deliveryArea: "INSIDE_DHAKA",
        shippingName: linkedCustomer.name,
        shippingPhone: linkedCustomerPhone,
        shippingAddress: "Dhanmondi, Dhaka",
        itemsSubtotalBdt: 749,
        deliveryChargeBdt: 60,
        totalBdt: 809,
      },
    });
    linkedOrderId = order.id;
    createdOrderIds.push(order.id);
  });

  afterAll(async () => {
    await prisma.auditLog.deleteMany({
      where: {
        entityType: "EXPENSE",
        entityId: { in: createdExpenseIds },
      },
    });
    await prisma.expense.deleteMany({
      where: { id: { in: createdExpenseIds } },
    });
    await prisma.order.deleteMany({
      where: { id: { in: createdOrderIds } },
    });
    await prisma.customer.deleteMany({
      where: { id: { in: createdCustomerIds } },
    });
    await prisma.session.deleteMany({
      where: { userId: { in: createdUserIds } },
    });
    await prisma.account.deleteMany({
      where: { userId: { in: createdUserIds } },
    });
    await prisma.user.deleteMany({
      where: { id: { in: createdUserIds } },
    });
    await disconnectPrisma();
  });

  it("refuses guests, members, owners without 2FA, and untrusted CSRF origins", async () => {
    const guestRes = await request(app).get("/api/admin/expenses");
    expect(guestRes.status).toBe(401);
    expect(guestRes.headers["cache-control"]).toBe("no-store");

    const memberRes = await request(app)
      .get("/api/admin/expenses/meta")
      .set("Cookie", memberCookie);
    expect(memberRes.status).toBe(403);

    const no2faRes = await request(app)
      .get("/api/admin/expenses")
      .set("Cookie", no2faCookie);
    expect(no2faRes.status).toBe(403);

    const badOriginPost = await request(app)
      .post("/api/admin/expenses")
      .set("Cookie", owner1Cookie)
      .set("Origin", "https://evil.example.com")
      .send({
        expenseDate: "2026-12-20",
        category: "PACKAGING",
        amountBdt: 500,
        paidByType: "PARTNER_PERSONAL",
        paidByUserId: owner1Id,
      });
    expect(badOriginPost.status).toBe(403);
  });

  it("exposes GET /api/admin/expenses/meta with strict { id, name } active Owner partners", async () => {
    const res = await request(app)
      .get("/api/admin/expenses/meta")
      .set("Cookie", owner1Cookie);

    expect(res.status).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.body.defaultExpenseDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(res.body.categories).toContain("COURIER_CHARGE");
    expect(res.body.payerTypes).toEqual(["PARTNER_PERSONAL", "BUSINESS_CASH"]);

    const partners = res.body.availablePartners as Array<Record<string, unknown>>;
    expect(Array.isArray(partners)).toBe(true);
    for (const p of partners) {
      expect(Object.keys(p).sort()).toEqual(["id", "name"]);
    }

    const partnerIds = partners.map((p) => p.id);
    expect(partnerIds).toContain(owner1Id);
    expect(partnerIds).toContain(owner2Id);
    expect(partnerIds).not.toContain(inactiveOwnerId);
    expect(partnerIds).not.toContain(memberId);
  });

  it("rejects impossible calendar dates, bad ranges, invalid amounts/partners, and unknown orders", async () => {
    // Impossible date 2026-02-31
    const badDateRes = await request(app)
      .post("/api/admin/expenses")
      .set("Cookie", owner1Cookie)
      .set("Origin", TEST_ORIGIN)
      .send({
        expenseDate: "2026-02-31",
        category: "MATERIALS",
        amountBdt: 200,
        paidByType: "PARTNER_PERSONAL",
        paidByUserId: owner1Id,
      });
    expect(badDateRes.status).toBe(400);

    // Decimal amount rejected
    const decimalRes = await request(app)
      .post("/api/admin/expenses")
      .set("Cookie", owner1Cookie)
      .set("Origin", TEST_ORIGIN)
      .send({
        expenseDate: "2026-12-20",
        category: "MATERIALS",
        amountBdt: 199.5,
        paidByType: "PARTNER_PERSONAL",
        paidByUserId: owner1Id,
      });
    expect(decimalRes.status).toBe(400);

    // Inactive partner rejected
    const inactivePartnerRes = await request(app)
      .post("/api/admin/expenses")
      .set("Cookie", owner1Cookie)
      .set("Origin", TEST_ORIGIN)
      .send({
        expenseDate: "2026-12-20",
        category: "MATERIALS",
        amountBdt: 300,
        paidByType: "PARTNER_PERSONAL",
        paidByUserId: inactiveOwnerId,
      });
    expect(inactivePartnerRes.status).toBe(400);
    expect(inactivePartnerRes.body.code).toBe("INVALID_PARTNER");

    // Unknown orderNumber rejected with 404
    const badOrderRes = await request(app)
      .post("/api/admin/expenses")
      .set("Cookie", owner1Cookie)
      .set("Origin", TEST_ORIGIN)
      .send({
        expenseDate: "2026-12-20",
        category: "COURIER_CHARGE",
        amountBdt: 120,
        paidByType: "BUSINESS_CASH",
        paidByUserId: owner1Id,
        orderNumber: "LE-DOES-NOT-EXIST",
      });
    expect(badOrderRes.status).toBe(404);
    expect(badOrderRes.body.code).toBe("ORDER_NOT_FOUND");

    // from > to rejected on GET
    const badRangeRes = await request(app)
      .get("/api/admin/expenses")
      .query({ from: "2026-12-25", to: "2026-12-20" })
      .set("Cookie", owner1Cookie);
    expect(badRangeRes.status).toBe(400);
  });

  it("enforces Asia/Dhaka midnight boundaries, ILIKE % escaping, filters, sort, pagination, and split partnerBreakdown", async () => {
    // Seed 2 boundary records on the SAME UTC date (2026-11-10) but DIFFERENT Dhaka days
    const lateDhaka10 = await prisma.expense.create({
      data: {
        // 2026-11-10 23:30 Asia/Dhaka = 2026-11-10T17:30:00Z
        expenseDate: new Date("2026-11-10T23:30:00+06:00"),
        category: "PACKAGING",
        amountBdt: 400,
        paidByType: "PARTNER_PERSONAL",
        paidByUserId: owner1Id,
        note: `Boundary late ${runId}`,
        createdById: owner1Id,
      },
    });
    const earlyDhaka11 = await prisma.expense.create({
      data: {
        // 2026-11-11 00:30 Asia/Dhaka = 2026-11-10T18:30:00Z
        expenseDate: new Date("2026-11-11T00:30:00+06:00"),
        category: "MARKETING",
        amountBdt: 900,
        paidByType: "BUSINESS_CASH",
        paidByUserId: owner1Id,
        note: `100% Boost ${runId}`,
        createdById: owner1Id,
      },
    });
    const partner2Personal = await prisma.expense.create({
      data: {
        expenseDate: new Date("2026-11-11T12:00:00+06:00"),
        category: "MATERIALS",
        amountBdt: 650,
        paidByType: "PARTNER_PERSONAL",
        paidByUserId: owner2Id,
        note: `Bottles refill ${runId}`,
        createdById: owner1Id,
      },
    });
    createdExpenseIds.push(
      lateDhaka10.id,
      earlyDhaka11.id,
      partner2Personal.id,
    );

    // Dhaka day 2026-11-10 includes ONLY lateDhaka10
    const day10Res = await request(app)
      .get("/api/admin/expenses")
      .query({ q: runId, from: "2026-11-10", to: "2026-11-10" })
      .set("Cookie", owner1Cookie);

    expect(day10Res.status).toBe(200);
    expect(day10Res.body.items).toHaveLength(1);
    expect(day10Res.body.items[0].id).toBe(lateDhaka10.id);
    expect(day10Res.body.items[0].expenseDateDhaka).toBe("2026-11-10");

    // Dhaka day 2026-11-11 includes earlyDhaka11 and partner2Personal
    const day11Res = await request(app)
      .get("/api/admin/expenses")
      .query({
        q: runId,
        from: "2026-11-11",
        to: "2026-11-11",
        sort: "AMOUNT_DESC",
      })
      .set("Cookie", owner1Cookie);

    expect(day11Res.status).toBe(200);
    expect(day11Res.body.items).toHaveLength(2);
    expect(day11Res.body.items[0].id).toBe(earlyDhaka11.id);
    expect(day11Res.body.items[1].id).toBe(partner2Personal.id);

    // Split partnerBreakdown across all 3 runId records
    const allRunRes = await request(app)
      .get("/api/admin/expenses")
      .query({ q: runId, sort: "AMOUNT_DESC", page: 1, pageSize: 2 })
      .set("Cookie", owner1Cookie);

    expect(allRunRes.status).toBe(200);
    expect(allRunRes.body.total).toBe(3);
    expect(allRunRes.body.totalPages).toBe(2);
    expect(allRunRes.body.items).toHaveLength(2);
    expect(allRunRes.body.summary.filteredTotalBdt).toBe(1950);
    expect(allRunRes.body.summary.partnerPersonalTotalBdt).toBe(1050);
    expect(allRunRes.body.summary.businessCashTotalBdt).toBe(900);

    const owner1Breakdown = allRunRes.body.summary.partnerBreakdown.find(
      (p: { partnerId: string }) => p.partnerId === owner1Id,
    );
    expect(owner1Breakdown).toMatchObject({
      partnerId: owner1Id,
      partnerPersonalBdt: 400,
      businessCashBdt: 900,
      totalBdt: 1300,
    });

    const owner2Breakdown = allRunRes.body.summary.partnerBreakdown.find(
      (p: { partnerId: string }) => p.partnerId === owner2Id,
    );
    expect(owner2Breakdown).toMatchObject({
      partnerId: owner2Id,
      partnerPersonalBdt: 650,
      businessCashBdt: 0,
      totalBdt: 650,
    });

    // ILIKE '%' wildcard escaping: literal '%' matches ONLY earlyDhaka11 ("100% Boost")
    const pctRes = await request(app)
      .get("/api/admin/expenses")
      .query({ q: "%" })
      .set("Cookie", owner1Cookie);

    expect(pctRes.status).toBe(200);
    const pctIds = pctRes.body.items.map((e: { id: string }) => e.id);
    expect(pctIds).toContain(earlyDhaka11.id);
    expect(pctIds).not.toContain(lateDhaka10.id);
    expect(pctIds).not.toContain(partner2Personal.id);

    // Filter by category & paidByUserId
    const catFilterRes = await request(app)
      .get("/api/admin/expenses")
      .query({
        q: runId,
        category: "MATERIALS",
        paidByType: "PARTNER_PERSONAL",
        paidByUserId: owner2Id,
      })
      .set("Cookie", owner1Cookie);

    expect(catFilterRes.status).toBe(200);
    expect(catFilterRes.body.items).toHaveLength(1);
    expect(catFilterRes.body.items[0].id).toBe(partner2Personal.id);
  });

  it("supports POST, PATCH (changed-fields-only AuditLog + orderNumber unlinking), and audited DELETE with 404 checks", async () => {
    // 1. Create with linked orderNumber (lowercase input normalized to uppercase)
    const createRes = await request(app)
      .post("/api/admin/expenses")
      .set("Cookie", owner1Cookie)
      .set("Origin", TEST_ORIGIN)
      .send({
        expenseDate: "2026-12-28",
        category: "COURIER_CHARGE",
        amountBdt: 120,
        paidByType: "PARTNER_PERSONAL",
        paidByUserId: owner1Id,
        orderNumber: linkedOrderNumber.toLowerCase(),
        note: `Pathao booking ${runId}`,
      });

    expect(createRes.status).toBe(201);
    const expenseId = createRes.body.expense.id as string;
    createdExpenseIds.push(expenseId);
    expect(createRes.body.expense.expenseDateDhaka).toBe("2026-12-28");
    expect(createRes.body.expense.order).toEqual({
      id: linkedOrderId,
      orderNumber: linkedOrderNumber,
    });

    const createLogs = await prisma.auditLog.findMany({
      where: {
        entityType: "EXPENSE",
        entityId: expenseId,
        action: "EXPENSE_CREATED",
      },
    });
    expect(createLogs).toHaveLength(1);

    // 2. PATCH rejects empty body and unknown ID
    const emptyPatch = await request(app)
      .patch(`/api/admin/expenses/${expenseId}`)
      .set("Cookie", owner1Cookie)
      .set("Origin", TEST_ORIGIN)
      .send({});
    expect(emptyPatch.status).toBe(400);

    const missingPatch = await request(app)
      .patch("/api/admin/expenses/nonexistent-expense-id")
      .set("Cookie", owner1Cookie)
      .set("Origin", TEST_ORIGIN)
      .send({ amountBdt: 150 });
    expect(missingPatch.status).toBe(404);
    expect(missingPatch.body.code).toBe("EXPENSE_NOT_FOUND");

    // 3. PATCH sends same expenseDate ("2026-12-28") + new amount + clears orderNumber
    const patchRes = await request(app)
      .patch(`/api/admin/expenses/${expenseId}`)
      .set("Cookie", owner1Cookie)
      .set("Origin", TEST_ORIGIN)
      .send({
        expenseDate: "2026-12-28",
        amountBdt: 145,
        orderNumber: "",
        note: `Updated courier charge ${runId}`,
      });

    expect(patchRes.status).toBe(200);
    expect(patchRes.body.expense.amountBdt).toBe(145);
    expect(patchRes.body.expense.order).toBeNull();
    expect(patchRes.body.expense.note).toBe(`Updated courier charge ${runId}`);

    const updateLogs = await prisma.auditLog.findMany({
      where: {
        entityType: "EXPENSE",
        entityId: expenseId,
        action: "EXPENSE_UPDATED",
      },
      orderBy: { createdAt: "desc" },
    });
    expect(updateLogs).toHaveLength(1);
    const beforePatch = updateLogs[0]?.beforeData as Record<string, unknown>;
    const afterPatch = updateLogs[0]?.afterData as Record<string, unknown>;
    // Unchanged expenseDate must NOT appear in AuditLog diff
    expect(beforePatch.expenseDateDhaka).toBeUndefined();
    expect(afterPatch.expenseDateDhaka).toBeUndefined();
    expect(beforePatch.amountBdt).toBe(120);
    expect(afterPatch.amountBdt).toBe(145);
    expect(beforePatch.orderNumber).toBe(linkedOrderNumber);
    expect(afterPatch.orderNumber).toBeNull();

    // 4. DELETE requires reason (3-300 chars) and returns 404 on unknown ID
    const noReasonDel = await request(app)
      .delete(`/api/admin/expenses/${expenseId}`)
      .set("Cookie", owner1Cookie)
      .set("Origin", TEST_ORIGIN)
      .send({ reason: "no" });
    expect(noReasonDel.status).toBe(400);

    const missingDel = await request(app)
      .delete("/api/admin/expenses/nonexistent-expense-id")
      .set("Cookie", owner1Cookie)
      .set("Origin", TEST_ORIGIN)
      .send({ reason: "Duplicate entry test" });
    expect(missingDel.status).toBe(404);
    expect(missingDel.body.code).toBe("EXPENSE_NOT_FOUND");

    // 5. Valid DELETE writes full snapshot to AuditLog and removes the row
    const deleteRes = await request(app)
      .delete(`/api/admin/expenses/${expenseId}`)
      .set("Cookie", owner1Cookie)
      .set("Origin", TEST_ORIGIN)
      .send({ reason: "Entered twice by mistake" });

    expect(deleteRes.status).toBe(200);
    expect(deleteRes.body).toEqual({ deletedId: expenseId });

    const remaining = await prisma.expense.findUnique({
      where: { id: expenseId },
    });
    expect(remaining).toBeNull();

    const deleteLogs = await prisma.auditLog.findMany({
      where: {
        entityType: "EXPENSE",
        entityId: expenseId,
        action: "EXPENSE_DELETED",
      },
    });
    expect(deleteLogs).toHaveLength(1);
    expect(deleteLogs[0]?.reason).toBe("Entered twice by mistake");
    const deleteSnapshot = deleteLogs[0]?.beforeData as Record<string, unknown>;
    expect(deleteSnapshot).toMatchObject({
      id: expenseId,
      expenseDateDhaka: "2026-12-28",
      category: "COURIER_CHARGE",
      amountBdt: 145,
      paidByType: "PARTNER_PERSONAL",
      paidByUserId: owner1Id,
      orderNumber: null,
      note: `Updated courier charge ${runId}`,
      reason: "Entered twice by mistake",
    });
    expect(typeof deleteSnapshot.paidByUserName).toBe("string");
  });
});
