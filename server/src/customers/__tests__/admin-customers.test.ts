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
const TEST_PASSWORD = "Strong-Customers-Test-Pass-2026!";

function toCookieHeader(res: request.Response): string {
  const header = res.headers["set-cookie"];
  if (!header) return "";
  const list = Array.isArray(header) ? header : [header];
  return list
    .map((cookie) => cookie.split(";")[0] ?? "")
    .filter(Boolean)
    .join("; ");
}

function makeUniqueBdPhone(seed: number): string {
  const suffix = String(seed).padStart(8, "0").slice(-8);
  return `017${suffix}`;
}

describe("Admin Customers API (/api/admin/customers)", () => {
  const runId = randomUUID().slice(0, 8);
  const phoneBase = Number.parseInt(runId.replace(/[^0-9]/g, "") || "4100", 10) * 100;

  const createdUserIds: string[] = [];
  const createdCustomerIds: string[] = [];
  const createdOrderIds: string[] = [];
  const createdPaymentIds: string[] = [];

  const app = createApp({ trustProxyHops: 1 });

  let ownerCookie = "";
  let ownerUserId = "";
  let memberCookie = "";
  let no2faCookie = "";

  // Seeded test customers
  let repeatCustomerId = "";
  let repeatCustomerPhone = "";
  let repeatOrderId1 = "";
  let repeatOrderId2 = "";
  let repeatOrderDuePaymentId = "";

  let dueCustomerId = "";
  let dueCustomerPhone = "";
  let dueLinkedEmail = "";

  let percentCustomerId = "";
  let percentCustomerPhone = "";

  async function seedUserAndLogin(opts: {
    prefix: string;
    role: "OWNER" | "MEMBER";
    enable2faAfterLogin?: boolean;
  }) {
    const email = `cust-${opts.prefix}-${runId}@la-esperanza.test`;
    const passwordHash = await hashPassword(TEST_PASSWORD);

    const user = await prisma.user.create({
      data: {
        email,
        emailVerified: true,
        name: `Cust ${opts.prefix}`,
        role: opts.role,
        isActive: true,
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

    const loginRes = await request(app)
      .post("/api/auth/sign-in/email")
      .set("Origin", TEST_ORIGIN)
      .set("X-Forwarded-For", `10.97.0.${createdUserIds.length + 1}`)
      .send({ email, password: TEST_PASSWORD });

    expect(loginRes.status).toBe(200);
    const cookie = toCookieHeader(loginRes);

    if (opts.enable2faAfterLogin) {
      await prisma.user.update({
        where: { id: user.id },
        data: { twoFactorEnabled: true },
      });
    }

    return { user, cookie, email };
  }

  beforeAll(async () => {
    const owner = await seedUserAndLogin({
      prefix: "owner",
      role: "OWNER",
      enable2faAfterLogin: true,
    });
    ownerCookie = owner.cookie;
    ownerUserId = owner.user.id;

    const member = await seedUserAndLogin({
      prefix: "member",
      role: "MEMBER",
    });
    memberCookie = member.cookie;

    const no2fa = await seedUserAndLogin({
      prefix: "no2fa",
      role: "OWNER",
      enable2faAfterLogin: false,
    });
    no2faCookie = no2fa.cookie;

    // 1. Repeat customer (2 active orders, 1 cancelled, 1 returned, 1 refund, 1 open due)
    repeatCustomerPhone = makeUniqueBdPhone(phoneBase + 11);
    const repeatCustomer = await prisma.customer.create({
      data: {
        name: `Rafiq Repeat ${runId}`,
        phone: repeatCustomerPhone,
        defaultAddress: "House 12, Dhanmondi, Dhaka",
        defaultArea: "INSIDE_DHAKA",
        notes: "Prefers evening delivery",
      },
    });
    repeatCustomerId = repeatCustomer.id;
    createdCustomerIds.push(repeatCustomer.id);

    // Order 1 (DELIVERED, 1000 BDT, VERIFIED 1000, REFUNDED 250 -> net verified 750)
    const ord1 = await prisma.order.create({
      data: {
        orderNumber: `LE-TST-${runId}-1`,
        customerId: repeatCustomer.id,
        channel: "WEBSITE",
        status: "DELIVERED",
        deliveryArea: "INSIDE_DHAKA",
        shippingName: repeatCustomer.name,
        shippingPhone: repeatCustomerPhone,
        shippingAddress: repeatCustomer.defaultAddress,
        itemsSubtotalBdt: 940,
        deliveryChargeBdt: 60,
        totalBdt: 1000,
        deliveredAt: new Date("2026-12-20T10:00:00Z"),
        createdAt: new Date("2026-12-19T10:00:00Z"),
      },
    });
    repeatOrderId1 = ord1.id;
    createdOrderIds.push(ord1.id);

    const p1a = await prisma.payment.create({
      data: {
        orderId: ord1.id,
        method: "BKASH",
        purpose: "ORDER_PAYMENT",
        status: "VERIFIED",
        amountBdt: 1000,
        holderType: "PARTNER",
        holderUserId: ownerUserId,
        verifiedById: ownerUserId,
        verifiedAt: new Date("2026-12-19T11:00:00Z"),
        receivedAt: new Date("2026-12-19T11:00:00Z"),
      },
    });
    const p1b = await prisma.payment.create({
      data: {
        orderId: ord1.id,
        method: "BKASH",
        purpose: "REFUND",
        status: "REFUNDED",
        amountBdt: 250,
        holderType: "PARTNER",
        holderUserId: ownerUserId,
        verifiedById: ownerUserId,
        verifiedAt: new Date("2026-12-20T12:00:00Z"),
        receivedAt: new Date("2026-12-20T12:00:00Z"),
      },
    });
    createdPaymentIds.push(p1a.id, p1b.id);

    // Order 2 (CONFIRMED, 500 BDT, DUE_FROM_CUSTOMER 500)
    const ord2 = await prisma.order.create({
      data: {
        orderNumber: `LE-TST-${runId}-2`,
        customerId: repeatCustomer.id,
        channel: "QUICK_SALE",
        status: "DELIVERED",
        deliveryArea: "IN_PERSON",
        shippingName: repeatCustomer.name,
        shippingPhone: repeatCustomerPhone,
        itemsSubtotalBdt: 500,
        deliveryChargeBdt: 0,
        totalBdt: 500,
        createdAt: new Date("2026-12-22T10:00:00Z"),
      },
    });
    repeatOrderId2 = ord2.id;
    createdOrderIds.push(ord2.id);

    const p2 = await prisma.payment.create({
      data: {
        orderId: ord2.id,
        method: "CASH",
        purpose: "ORDER_PAYMENT",
        status: "DUE_FROM_CUSTOMER",
        amountBdt: 500,
        holderType: "CUSTOMER_DUE",
      },
    });
    repeatOrderDuePaymentId = p2.id;
    createdPaymentIds.push(p2.id);

    // Order 3 (CANCELLED, 800 BDT, DUE_FROM_CUSTOMER 800 -> must be excluded from spend, orderCount, and dueBalance)
    const ord3 = await prisma.order.create({
      data: {
        orderNumber: `LE-TST-${runId}-3`,
        customerId: repeatCustomer.id,
        channel: "WHATSAPP",
        status: "CANCELLED",
        deliveryArea: "INSIDE_DHAKA",
        shippingName: repeatCustomer.name,
        shippingPhone: repeatCustomerPhone,
        shippingAddress: repeatCustomer.defaultAddress,
        itemsSubtotalBdt: 740,
        deliveryChargeBdt: 60,
        totalBdt: 800,
        cancelledAt: new Date("2026-12-23T10:00:00Z"),
        createdAt: new Date("2026-12-23T09:00:00Z"),
      },
    });
    createdOrderIds.push(ord3.id);

    const p3 = await prisma.payment.create({
      data: {
        orderId: ord3.id,
        method: "CASH",
        purpose: "ORDER_PAYMENT",
        status: "DUE_FROM_CUSTOMER",
        amountBdt: 800,
        holderType: "CUSTOMER_DUE",
      },
    });
    createdPaymentIds.push(p3.id);

    // Order 4 (RETURNED, 600 BDT -> excluded from orderCount & totalSpentBdt, counted in returnedCount)
    const ord4 = await prisma.order.create({
      data: {
        orderNumber: `LE-TST-${runId}-4`,
        customerId: repeatCustomer.id,
        channel: "WEBSITE",
        status: "RETURNED",
        deliveryArea: "INSIDE_DHAKA",
        shippingName: repeatCustomer.name,
        shippingPhone: repeatCustomerPhone,
        shippingAddress: repeatCustomer.defaultAddress,
        itemsSubtotalBdt: 540,
        deliveryChargeBdt: 60,
        totalBdt: 600,
        returnedAt: new Date("2026-12-24T10:00:00Z"),
        createdAt: new Date("2026-12-24T09:00:00Z"),
      },
    });
    createdOrderIds.push(ord4.id);

    // 2. Customer linked to a User email (OUTSIDE_DHAKA, 1 active order, 1 open due on RETURNED order)
    dueCustomerPhone = makeUniqueBdPhone(phoneBase + 22);
    dueLinkedEmail = `linked-buyer-${runId}@la-esperanza.test`;
    const linkedUser = await prisma.user.create({
      data: {
        email: dueLinkedEmail,
        emailVerified: true,
        name: `Nadia Linked ${runId}`,
        role: "MEMBER",
        isActive: true,
      },
    });
    createdUserIds.push(linkedUser.id);

    const dueCustomer = await prisma.customer.create({
      data: {
        name: `Nadia Chattogram ${runId}`,
        phone: dueCustomerPhone,
        defaultAddress: "Agrabad, Chattogram",
        defaultArea: "OUTSIDE_DHAKA",
        userId: linkedUser.id,
      },
    });
    dueCustomerId = dueCustomer.id;
    createdCustomerIds.push(dueCustomer.id);

    const ord5 = await prisma.order.create({
      data: {
        orderNumber: `LE-TST-${runId}-5`,
        customerId: dueCustomer.id,
        channel: "WEBSITE",
        status: "RETURNED",
        deliveryArea: "OUTSIDE_DHAKA",
        shippingName: dueCustomer.name,
        shippingPhone: dueCustomerPhone,
        shippingAddress: dueCustomer.defaultAddress,
        itemsSubtotalBdt: 1200,
        deliveryChargeBdt: 120,
        totalBdt: 1320,
        returnedAt: new Date("2026-12-25T10:00:00Z"),
        createdAt: new Date("2026-12-25T09:00:00Z"),
      },
    });
    createdOrderIds.push(ord5.id);

    const p5 = await prisma.payment.create({
      data: {
        orderId: ord5.id,
        method: "CASH",
        purpose: "ORDER_PAYMENT",
        status: "DUE_FROM_CUSTOMER",
        amountBdt: 300,
        holderType: "CUSTOMER_DUE",
      },
    });
    createdPaymentIds.push(p5.id);

    // 3. Customer with literal '%' in name to verify ILIKE wildcard escaping
    percentCustomerPhone = makeUniqueBdPhone(phoneBase + 33);
    const percentCustomer = await prisma.customer.create({
      data: {
        name: `100% Pure ${runId}`,
        phone: percentCustomerPhone,
        defaultArea: "IN_PERSON",
      },
    });
    percentCustomerId = percentCustomer.id;
    createdCustomerIds.push(percentCustomer.id);
  });

  afterAll(async () => {
    await prisma.auditLog.deleteMany({
      where: {
        OR: [
          { entityType: "CUSTOMER", entityId: { in: createdCustomerIds } },
          { entityType: "ORDER", entityId: { in: createdOrderIds } },
          { entityType: "PAYMENT", entityId: { in: createdPaymentIds } },
        ],
      },
    });
    await prisma.payment.deleteMany({
      where: { orderId: { in: createdOrderIds } },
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
    const guestRes = await request(app).get("/api/admin/customers");
    expect(guestRes.status).toBe(401);
    expect(guestRes.headers["cache-control"]).toBe("no-store");

    const memberRes = await request(app)
      .get("/api/admin/customers")
      .set("Cookie", memberCookie);
    expect(memberRes.status).toBe(403);

    const no2faRes = await request(app)
      .get("/api/admin/customers")
      .set("Cookie", no2faCookie);
    expect(no2faRes.status).toBe(403);

    const badOriginPatch = await request(app)
      .patch(`/api/admin/customers/${repeatCustomerId}`)
      .set("Cookie", ownerCookie)
      .set("Origin", "https://evil.example.com")
      .send({ name: "Blocked Update" });
    expect(badOriginPatch.status).toBe(403);
  });

  it("supports normalized +880/dashed phone search, email search, ILIKE % escaping, filters, sort, and pagination", async () => {
    // Search by +880 dashed format finds normalized 01XXXXXXXXX phone
    const dashedPhone = `+88${repeatCustomerPhone.slice(0, 5)}-${repeatCustomerPhone.slice(5)}`;
    const phoneRes = await request(app)
      .get("/api/admin/customers")
      .query({ q: dashedPhone })
      .set("Cookie", ownerCookie);

    expect(phoneRes.status).toBe(200);
    expect(phoneRes.body.items).toHaveLength(1);
    expect(phoneRes.body.items[0].id).toBe(repeatCustomerId);
    expect(phoneRes.body.items[0].orderCount).toBe(2);
    expect(phoneRes.body.items[0].totalOrdersCount).toBe(4);
    expect(phoneRes.body.items[0].totalSpentBdt).toBe(1500);
    expect(phoneRes.body.items[0].dueBalanceBdt).toBe(500);

    // Search by linked user email
    const emailRes = await request(app)
      .get("/api/admin/customers")
      .query({ q: dueLinkedEmail })
      .set("Cookie", ownerCookie);

    expect(emailRes.status).toBe(200);
    expect(emailRes.body.items).toHaveLength(1);
    expect(emailRes.body.items[0].id).toBe(dueCustomerId);
    expect(emailRes.body.items[0].email).toBe(dueLinkedEmail);
    // Open due on RETURNED order is NOT hidden
    expect(emailRes.body.items[0].dueBalanceBdt).toBe(300);
    expect(emailRes.body.items[0].orderCount).toBe(0);
    expect(emailRes.body.items[0].totalSpentBdt).toBe(0);

    // ILIKE wildcard '%' must match literally, not every customer
    const percentRes = await request(app)
      .get("/api/admin/customers")
      .query({ q: `100% Pure ${runId}` })
      .set("Cookie", ownerCookie);

    expect(percentRes.status).toBe(200);
    expect(percentRes.body.items).toHaveLength(1);
    expect(percentRes.body.items[0].id).toBe(percentCustomerId);

    const literalPercentOnly = await request(app)
      .get("/api/admin/customers")
      .query({ q: "%" })
      .set("Cookie", ownerCookie);

    expect(literalPercentOnly.status).toBe(200);
    const percentIds = literalPercentOnly.body.items.map(
      (c: { id: string }) => c.id,
    );
    expect(percentIds).toContain(percentCustomerId);
    expect(percentIds).not.toContain(repeatCustomerId);
    expect(percentIds).not.toContain(dueCustomerId);

    // Filter REPEAT scoped by runId
    const repeatRes = await request(app)
      .get("/api/admin/customers")
      .query({ q: runId, filter: "REPEAT" })
      .set("Cookie", ownerCookie);

    expect(repeatRes.status).toBe(200);
    expect(repeatRes.body.items).toHaveLength(1);
    expect(repeatRes.body.items[0].id).toBe(repeatCustomerId);

    // Filter HAS_DUE sorted by DUE_DESC + pagination
    const duePage1 = await request(app)
      .get("/api/admin/customers")
      .query({
        q: runId,
        filter: "HAS_DUE",
        sort: "DUE_DESC",
        page: 1,
        pageSize: 1,
      })
      .set("Cookie", ownerCookie);

    expect(duePage1.status).toBe(200);
    expect(duePage1.body.total).toBe(2);
    expect(duePage1.body.totalPages).toBe(2);
    expect(duePage1.body.items).toHaveLength(1);
    expect(duePage1.body.items[0].id).toBe(repeatCustomerId);

    const duePage2 = await request(app)
      .get("/api/admin/customers")
      .query({
        q: runId,
        filter: "HAS_DUE",
        sort: "DUE_DESC",
        page: 2,
        pageSize: 1,
      })
      .set("Cookie", ownerCookie);

    expect(duePage2.status).toBe(200);
    expect(duePage2.body.items).toHaveLength(1);
    expect(duePage2.body.items[0].id).toBe(dueCustomerId);

    // Area filter
    const areaRes = await request(app)
      .get("/api/admin/customers")
      .query({ q: runId, area: "OUTSIDE_DHAKA" })
      .set("Cookie", ownerCookie);

    expect(areaRes.status).toBe(200);
    expect(areaRes.body.items).toHaveLength(1);
    expect(areaRes.body.items[0].id).toBe(dueCustomerId);
  });

  it("returns exact detail aggregates (refund deducted, cancelled/returned counts, open dues) and updates due to 0 after settlement", async () => {
    const missingRes = await request(app)
      .get("/api/admin/customers/nonexistent-customer-id")
      .set("Cookie", ownerCookie);
    expect(missingRes.status).toBe(404);

    const detailRes = await request(app)
      .get(`/api/admin/customers/${repeatCustomerId}`)
      .set("Cookie", ownerCookie);

    expect(detailRes.status).toBe(200);
    const { customer } = detailRes.body;
    expect(customer.id).toBe(repeatCustomerId);
    expect(customer.stats.orderCount).toBe(2);
    expect(customer.stats.totalOrdersCount).toBe(4);
    expect(customer.stats.cancelledCount).toBe(1);
    expect(customer.stats.returnedCount).toBe(1);
    expect(customer.stats.totalSpentBdt).toBe(1500);
    // 1000 VERIFIED - 250 REFUNDED = 750
    expect(customer.stats.verifiedPaidBdt).toBe(750);
    expect(customer.stats.refundedBdt).toBe(250);
    // Only order 2's 500 due counts (cancelled order 3's 800 due is excluded)
    expect(customer.stats.dueBalanceBdt).toBe(500);
    expect(customer.stats.openDueCount).toBe(1);
    expect(customer.openDues).toHaveLength(1);
    expect(customer.openDues[0].paymentId).toBe(repeatOrderDuePaymentId);
    expect(customer.openDues[0].orderId).toBe(repeatOrderId2);
    // Order history still shows all 4 orders including cancelled & returned
    expect(customer.orders).toHaveLength(4);

    // Settle the 500 BDT customer due via admin orders settlement route
    const settleRes = await request(app)
      .patch(
        `/api/admin/orders/${repeatOrderId2}/payments/${repeatOrderDuePaymentId}/settle`,
      )
      .set("Cookie", ownerCookie)
      .set("Origin", TEST_ORIGIN)
      .send({
        receivedByPartnerId: ownerUserId,
        method: "CASH",
        notes: "Settled in cash",
      });

    expect(settleRes.status).toBe(200);

    // Verify due balance drops to 0 and verifiedPaidBdt increases by 500 (750 + 500 = 1250)
    const afterSettleRes = await request(app)
      .get(`/api/admin/customers/${repeatCustomerId}`)
      .set("Cookie", ownerCookie);

    expect(afterSettleRes.status).toBe(200);
    expect(afterSettleRes.body.customer.stats.dueBalanceBdt).toBe(0);
    expect(afterSettleRes.body.customer.stats.openDueCount).toBe(0);
    expect(afterSettleRes.body.customer.stats.verifiedPaidBdt).toBe(1250);
    expect(afterSettleRes.body.customer.openDues).toHaveLength(0);
  });

  it("validates PATCH updates, rejects empty body and duplicate phone (409), writes AuditLog, and preserves historical Order.shippingPhone", async () => {
    // Empty body rejected
    const emptyRes = await request(app)
      .patch(`/api/admin/customers/${repeatCustomerId}`)
      .set("Cookie", ownerCookie)
      .set("Origin", TEST_ORIGIN)
      .send({});
    expect(emptyRes.status).toBe(400);

    // Unknown field rejected (.strict())
    const extraFieldRes = await request(app)
      .patch(`/api/admin/customers/${repeatCustomerId}`)
      .set("Cookie", ownerCookie)
      .set("Origin", TEST_ORIGIN)
      .send({ name: "Valid Name", email: "not-on-customer@test.com" });
    expect(extraFieldRes.status).toBe(400);

    // Duplicate phone rejected with 409 DUPLICATE_CUSTOMER_PHONE
    const dupPhoneRes = await request(app)
      .patch(`/api/admin/customers/${repeatCustomerId}`)
      .set("Cookie", ownerCookie)
      .set("Origin", TEST_ORIGIN)
      .send({ phone: `+88${dueCustomerPhone}` });
    expect(dupPhoneRes.status).toBe(409);
    expect(dupPhoneRes.body.code).toBe("DUPLICATE_CUSTOMER_PHONE");

    // Valid update (normalized phone + name + notes + area)
    const updatedPhone = makeUniqueBdPhone(phoneBase + 99);
    const updateRes = await request(app)
      .patch(`/api/admin/customers/${repeatCustomerId}`)
      .set("Cookie", ownerCookie)
      .set("Origin", TEST_ORIGIN)
      .send({
        name: `Rafiq Updated ${runId}`,
        phone: `+88${updatedPhone.slice(0, 5)}-${updatedPhone.slice(5)}`,
        defaultArea: "OUTSIDE_DHAKA",
        defaultAddress: "House 44, Sylhet",
        notes: "VIP repeat customer",
      });

    expect(updateRes.status).toBe(200);
    expect(updateRes.body.customer.name).toBe(`Rafiq Updated ${runId}`);
    expect(updateRes.body.customer.phone).toBe(updatedPhone);
    expect(updateRes.body.customer.defaultArea).toBe("OUTSIDE_DHAKA");
    expect(updateRes.body.customer.defaultAddress).toBe("House 44, Sylhet");
    expect(updateRes.body.customer.notes).toBe("VIP repeat customer");

    // AuditLog written with exact beforeData/afterData
    expect(updateRes.body.customer.auditLogs.length).toBeGreaterThanOrEqual(1);
    const latestAudit = updateRes.body.customer.auditLogs[0];
    expect(latestAudit.action).toBe("CUSTOMER_UPDATED");
    expect(latestAudit.beforeData.phone).toBe(repeatCustomerPhone);
    expect(latestAudit.afterData.phone).toBe(updatedPhone);
    expect(latestAudit.afterData.notes).toBe("VIP repeat customer");

    // Historical Order.shippingPhone snapshot remains untouched
    const historicalOrder = await prisma.order.findUnique({
      where: { id: repeatOrderId1 },
      select: { shippingPhone: true },
    });
    expect(historicalOrder?.shippingPhone).toBe(repeatCustomerPhone);
  });
});
