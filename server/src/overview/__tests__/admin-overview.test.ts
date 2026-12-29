import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { configureTestDatabaseEnv } from "../../auth/__tests__/test-env.js";

// Bind Prisma strictly to TEST_DATABASE_URL before importing app / prisma
configureTestDatabaseEnv();

const { hashPassword } = await import("better-auth/crypto");
const { createApp } = await import("../../app.js");
const { disconnectPrisma, prisma } = await import("../../db/prisma.js");
const { getAdminOverview, resolveOverviewWindows } = await import(
  "../overview-service.js"
);

const TEST_ORIGIN = process.env.CLIENT_ORIGIN ?? "http://localhost:3000";
const TEST_PASSWORD = "Strong-Overview-Test-Pass-2026!";

function addDaysYmd(ymd: string, delta: number): string {
  const parts = ymd.split("-");
  const utc = new Date(
    Date.UTC(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]) + delta),
  );
  const y = String(utc.getUTCFullYear()).padStart(4, "0");
  const m = String(utc.getUTCMonth() + 1).padStart(2, "0");
  const d = String(utc.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function toCookieHeader(res: request.Response): string {
  const header = res.headers["set-cookie"];
  if (!header) return "";
  const list = Array.isArray(header) ? header : [header];
  return list
    .map((cookie) => cookie.split(";")[0] ?? "")
    .filter(Boolean)
    .join("; ");
}

describe("Admin Overview API (GET /api/admin/overview)", () => {
  const runId = randomUUID().slice(0, 8);
  const createdUserIds: string[] = [];
  const createdProductIds: string[] = [];
  const createdVariantIds: string[] = [];
  const createdCustomerIds: string[] = [];
  const createdOrderIds: string[] = [];
  const createdExpenseIds: string[] = [];
  const createdReviewIds: string[] = [];

  const app = createApp({ trustProxyHops: 1 });

  let owner1Cookie = "";
  let owner1Id = "";
  let owner1Email = "";
  let owner2Id = "";
  let owner2Email = "";
  let memberCookie = "";
  let no2faCookie = "";

  async function seedUserAndLogin(opts: {
    prefix: string;
    role: "OWNER" | "MEMBER";
    isActive?: boolean;
    enable2faAfterLogin?: boolean;
    skipLogin?: boolean;
  }) {
    const email = `ovw-${opts.prefix}-${runId}@la-esperanza.test`;
    const passwordHash = await hashPassword(TEST_PASSWORD);

    const user = await prisma.user.create({
      data: {
        email,
        emailVerified: true,
        name: `Ovw ${opts.prefix} ${runId}`,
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
      return { user, cookie: "", email };
    }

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
    const owner1 = await seedUserAndLogin({
      prefix: "owner1",
      role: "OWNER",
      enable2faAfterLogin: true,
    });
    owner1Cookie = owner1.cookie;
    owner1Id = owner1.user.id;
    owner1Email = owner1.email;

    const owner2 = await seedUserAndLogin({
      prefix: "owner2",
      role: "OWNER",
      skipLogin: true,
    });
    owner2Id = owner2.user.id;
    owner2Email = owner2.email;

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
  });

  afterAll(async () => {
    if (createdExpenseIds.length > 0) {
      await prisma.expense.deleteMany({
        where: { id: { in: createdExpenseIds } },
      });
    }
    if (createdOrderIds.length > 0) {
      await prisma.payment.deleteMany({
        where: { orderId: { in: createdOrderIds } },
      });
      await prisma.orderItem.deleteMany({
        where: { orderId: { in: createdOrderIds } },
      });
      await prisma.orderBundle.deleteMany({
        where: { orderId: { in: createdOrderIds } },
      });
      await prisma.order.deleteMany({
        where: { id: { in: createdOrderIds } },
      });
    }
    if (createdCustomerIds.length > 0) {
      await prisma.customer.deleteMany({
        where: { id: { in: createdCustomerIds } },
      });
    }
    if (createdReviewIds.length > 0) {
      await prisma.review.deleteMany({
        where: { id: { in: createdReviewIds } },
      });
    }
    if (createdVariantIds.length > 0) {
      await prisma.productVariant.deleteMany({
        where: { id: { in: createdVariantIds } },
      });
    }
    if (createdProductIds.length > 0) {
      await prisma.product.deleteMany({
        where: { id: { in: createdProductIds } },
      });
    }
    if (createdUserIds.length > 0) {
      await prisma.session.deleteMany({
        where: { userId: { in: createdUserIds } },
      });
      await prisma.account.deleteMany({
        where: { userId: { in: createdUserIds } },
      });
      await prisma.user.deleteMany({
        where: { id: { in: createdUserIds } },
      });
    }
    await disconnectPrisma();
  });

  it("enforces auth, 2FA, CSRF origin, Cache-Control: no-store, and strict query validation", async () => {
    const guestRes = await request(app).get("/api/admin/overview");
    expect(guestRes.status).toBe(401);

    const memberRes = await request(app)
      .get("/api/admin/overview")
      .set("Cookie", memberCookie);
    expect(memberRes.status).toBe(403);

    const no2faRes = await request(app)
      .get("/api/admin/overview")
      .set("Cookie", no2faCookie);
    expect(no2faRes.status).toBe(403);

    // State-changing CSRF check applies on non-GET; verify GET allows valid origin
    // and rejects invalid range or stray query params
    const badRangeRes = await request(app)
      .get("/api/admin/overview?range=90d")
      .set("Cookie", owner1Cookie);
    expect(badRangeRes.status).toBe(400);

    const extraParamRes = await request(app)
      .get("/api/admin/overview?range=30d&bogus=1")
      .set("Cookie", owner1Cookie);
    expect(extraParamRes.status).toBe(400);

    // Untrusted Origin on admin mutation route (CSRF sanity)
    const badOriginRes = await request(app)
      .post("/api/admin/overview")
      .set("Cookie", owner1Cookie)
      .set("Origin", "https://evil.example");
    expect(badOriginRes.status).toBe(403);

    const okRes = await request(app)
      .get("/api/admin/overview?range=30d&disableRefresh=true")
      .set("Cookie", owner1Cookie);
    expect(okRes.status).toBe(200);
    expect(okRes.headers["cache-control"]).toBe("no-store");
    expect(okRes.body.range).toBe("30d");
    expect(okRes.body.dailySeries).toHaveLength(30);
  });

  it("handles empty periods with zero-filled buckets and clamps MTD prior-month comparison", async () => {
    // March 31 MTD -> compares Mar 1..31 vs Feb 1..28 (clamped)
    const mar31Windows = resolveOverviewWindows(
      "month",
      new Date("2026-03-31T12:00:00.000+06:00"),
    );
    expect(mar31Windows.fromDhaka).toBe("2026-03-01");
    expect(mar31Windows.toDhaka).toBe("2026-03-31");
    expect(mar31Windows.priorStartUtc?.toISOString()).toBe(
      new Date("2026-02-01T00:00:00.000+06:00").toISOString(),
    );
    expect(mar31Windows.priorEndUtc?.toISOString()).toBe(
      new Date("2026-03-01T00:00:00.000+06:00").toISOString(),
    );

    // Historical empty date window -> clean zeros & zero-filled buckets
    const emptyOverview = await getAdminOverview("30d", {
      now: new Date("2020-01-15T12:00:00.000+06:00"),
    });
    expect(emptyOverview.sales.totalSalesBdt).toBe(0);
    expect(emptyOverview.sales.orderCount).toBe(0);
    expect(emptyOverview.sales.priorPeriodSalesBdt).toBe(0);
    expect(emptyOverview.sales.salesChangePct).toBeNull();
    expect(emptyOverview.today.ordersCount).toBe(0);
    expect(emptyOverview.cashFlow.netCashProfitBdt).toBe(0);
    expect(emptyOverview.dailySeries).toHaveLength(30);
    expect(
      emptyOverview.dailySeries.every(
        (b) => b.totalSalesBdt === 0 && b.paidBdt === 0 && b.pendingBdt === 0,
      ),
    ).toBe(true);
  });

  it("computes Dhaka midnight crossovers, refunds, cancels, returns, dues, expenses, partner cash, gross margin, and queues without PII leaks", async () => {
    // Capture clean pre-seed baseline so assertions are exact even if test DB has prior records
    const baselineTodayRes = await request(app)
      .get("/api/admin/overview?range=today")
      .set("Cookie", owner1Cookie);
    expect(baselineTodayRes.status).toBe(200);
    const baseToday = baselineTodayRes.body;

    const baseline7dRes = await request(app)
      .get("/api/admin/overview?range=7d")
      .set("Cookie", owner1Cookie);
    expect(baseline7dRes.status).toBe(200);
    const base7d = baseline7dRes.body;

    const todayDhaka: string = base7d.period.todayDhaka;
    const yesterdayDhaka = addDaysYmd(todayDhaka, -1);

    const yesterdayLateDhaka = new Date(
      `${yesterdayDhaka}T23:30:00.000+06:00`,
    );
    const todayEarlyDhaka = new Date(`${todayDhaka}T00:15:00.000+06:00`);
    const todayNoonDhaka = new Date(`${todayDhaka}T12:00:00.000+06:00`);

    // Seed product + 3 variants (1 low-stock active, 1 healthy active, 1 low-stock inactive)
    const product = await prisma.product.create({
      data: {
        slug: `ovw-scent-${runId}`,
        name: `Ovw Scent ${runId}`,
        inspiredBy: "Test Ref",
        gender: "UNISEX",
        isActive: true,
      },
    });
    createdProductIds.push(product.id);

    const v15Low = await prisma.productVariant.create({
      data: {
        productId: product.id,
        sku: `OVW-${runId}-15`,
        sizeType: "BOTTLE_15ML",
        sizeLabel: "15 ml",
        priceBdt: 500,
        costBdt: 300,
        stockOnHand: 4,
        stockReserved: 1, // available = 3 <= threshold 5 -> LOW STOCK
        lowStockThreshold: 5,
        isActive: true,
      },
    });
    const vTesterHealthy = await prisma.productVariant.create({
      data: {
        productId: product.id,
        sku: `OVW-${runId}-T`,
        sizeType: "TESTER_1_5ML",
        sizeLabel: "1.5 ml Tester",
        priceBdt: 69,
        costBdt: 25,
        stockOnHand: 20,
        stockReserved: 0, // available = 20 > 5 -> healthy
        lowStockThreshold: 5,
        isActive: true,
      },
    });
    const v30InactiveLow = await prisma.productVariant.create({
      data: {
        productId: product.id,
        sku: `OVW-${runId}-30`,
        sizeType: "BOTTLE_30ML",
        sizeLabel: "30 ml",
        priceBdt: 800,
        costBdt: null,
        stockOnHand: 0,
        stockReserved: 0, // inactive -> must NOT count toward lowStockCount
        lowStockThreshold: 5,
        isActive: false,
      },
    });
    createdVariantIds.push(v15Low.id, vTesterHealthy.id, v30InactiveLow.id);

    const customer = await prisma.customer.create({
      data: {
        name: `Ovw Buyer ${runId}`,
        phone: `017${String(Math.floor(10000000 + Math.random() * 89999999))}`,
      },
    });
    createdCustomerIds.push(customer.id);

    // Order 1 (TODAY 00:15 +06:00): WEBSITE, CONFIRMED, fully costed (2x15ml + 1x free tester)
    // itemsSubtotal=1000, discount=100, delivery=120 -> total=1020; product revenue=900, COGS=625, margin=275
    // Payments: VERIFIED 1020 (Owner 1), REFUNDED 220 (Owner 1) -> chart paid=800, pending=220
    const order1 = await prisma.order.create({
      data: {
        orderNumber: `OVW-${runId}-1`,
        customerId: customer.id,
        channel: "WEBSITE",
        status: "CONFIRMED",
        deliveryArea: "OUTSIDE_DHAKA",
        shippingName: customer.name,
        shippingPhone: customer.phone,
        shippingAddress: "Chattogram",
        itemsSubtotalBdt: 1000,
        discountBdt: 100,
        deliveryChargeBdt: 120,
        totalBdt: 1020,
        advanceRequiredBdt: 120,
        createdAt: todayEarlyDhaka,
      },
    });
    createdOrderIds.push(order1.id);
    await prisma.orderItem.createMany({
      data: [
        {
          orderId: order1.id,
          variantId: v15Low.id,
          itemType: "STANDARD",
          productNameSnapshot: product.name,
          sizeLabelSnapshot: "15 ml",
          quantity: 2,
          unitPriceBdt: 500,
          lineTotalBdt: 1000,
          unitCostBdt: 300,
        },
        {
          orderId: order1.id,
          variantId: vTesterHealthy.id,
          itemType: "FREE_TESTER",
          productNameSnapshot: product.name,
          sizeLabelSnapshot: "1.5 ml Tester",
          quantity: 1,
          unitPriceBdt: 0,
          lineTotalBdt: 0,
          unitCostBdt: 25,
        },
      ],
    });
    await prisma.payment.createMany({
      data: [
        {
          orderId: order1.id,
          method: "BKASH",
          purpose: "ORDER_PAYMENT",
          status: "VERIFIED",
          amountBdt: 1020,
          holderType: "PARTNER",
          holderUserId: owner1Id,
          verifiedById: owner1Id,
          verifiedAt: todayEarlyDhaka,
          receivedAt: todayEarlyDhaka,
          createdAt: todayEarlyDhaka,
        },
        {
          orderId: order1.id,
          method: "BKASH",
          purpose: "REFUND",
          status: "REFUNDED",
          amountBdt: 220,
          holderType: "PARTNER",
          holderUserId: owner1Id,
          verifiedById: owner1Id,
          verifiedAt: todayNoonDhaka,
          createdAt: todayNoonDhaka,
        },
      ],
    });

    // Order 2 (YESTERDAY 23:30 +06:00): WHATSAPP (Social), SENT_TO_PATHAO, UNCOSTED (unitCostBdt: null)
    // total=800; Payments: DUE_FROM_COURIER 600, PENDING_VERIFICATION 200
    const order2 = await prisma.order.create({
      data: {
        orderNumber: `OVW-${runId}-2`,
        customerId: customer.id,
        channel: "WHATSAPP",
        status: "SENT_TO_PATHAO",
        deliveryArea: "INSIDE_DHAKA",
        shippingName: customer.name,
        shippingPhone: customer.phone,
        shippingAddress: "Dhaka",
        itemsSubtotalBdt: 740,
        discountBdt: 0,
        deliveryChargeBdt: 60,
        totalBdt: 800,
        advanceRequiredBdt: 0,
        createdAt: yesterdayLateDhaka,
      },
    });
    createdOrderIds.push(order2.id);
    await prisma.orderItem.create({
      data: {
        orderId: order2.id,
        variantId: v15Low.id,
        itemType: "STANDARD",
        productNameSnapshot: product.name,
        sizeLabelSnapshot: "15 ml",
        quantity: 1,
        unitPriceBdt: 740,
        lineTotalBdt: 740,
        unitCostBdt: null, // uncosted!
      },
    });
    await prisma.payment.createMany({
      data: [
        {
          orderId: order2.id,
          method: "COD",
          purpose: "COD_COLLECTION",
          status: "DUE_FROM_COURIER",
          amountBdt: 600,
          holderType: "COURIER",
          courierName: "Pathao",
          createdAt: yesterdayLateDhaka,
        },
        {
          orderId: order2.id,
          method: "NAGAD",
          purpose: "ORDER_PAYMENT",
          status: "PENDING_VERIFICATION",
          amountBdt: 200,
          holderType: "PARTNER",
          createdAt: yesterdayLateDhaka,
        },
      ],
    });

    // Order 3 (TODAY): QUICK_SALE, DELIVERED, fully costed (itemsSubtotal=500, total=500, COGS=300)
    // Payments: VERIFIED 350 (Owner 2), DUE_FROM_CUSTOMER 150
    const order3 = await prisma.order.create({
      data: {
        orderNumber: `OVW-${runId}-3`,
        customerId: customer.id,
        channel: "QUICK_SALE",
        status: "DELIVERED",
        deliveryArea: "IN_PERSON",
        shippingName: customer.name,
        shippingPhone: customer.phone,
        itemsSubtotalBdt: 500,
        discountBdt: 0,
        deliveryChargeBdt: 0,
        totalBdt: 500,
        advanceRequiredBdt: 0,
        createdAt: todayNoonDhaka,
      },
    });
    createdOrderIds.push(order3.id);
    await prisma.orderItem.create({
      data: {
        orderId: order3.id,
        variantId: v15Low.id,
        itemType: "STANDARD",
        productNameSnapshot: product.name,
        sizeLabelSnapshot: "15 ml",
        quantity: 1,
        unitPriceBdt: 500,
        lineTotalBdt: 500,
        unitCostBdt: 300,
      },
    });
    await prisma.payment.createMany({
      data: [
        {
          orderId: order3.id,
          method: "CASH",
          purpose: "ORDER_PAYMENT",
          status: "VERIFIED",
          amountBdt: 350,
          holderType: "PARTNER",
          holderUserId: owner2Id,
          verifiedById: owner1Id,
          verifiedAt: todayNoonDhaka,
          receivedAt: todayNoonDhaka,
          createdAt: todayNoonDhaka,
        },
        {
          orderId: order3.id,
          method: "CASH",
          purpose: "DUE_SETTLEMENT",
          status: "DUE_FROM_CUSTOMER",
          amountBdt: 150,
          holderType: "CUSTOMER_DUE",
          createdAt: todayNoonDhaka,
        },
      ],
    });

    // Order 4 (TODAY): CANCELLED — excluded from sales, chart, and open dues,
    // BUT real VERIFIED 400 and REFUNDED 300 (Owner 2) stay in cash flow & partner cash held
    const order4 = await prisma.order.create({
      data: {
        orderNumber: `OVW-${runId}-4`,
        customerId: customer.id,
        channel: "WEBSITE",
        status: "CANCELLED",
        deliveryArea: "INSIDE_DHAKA",
        shippingName: customer.name,
        shippingPhone: customer.phone,
        shippingAddress: "Dhaka",
        itemsSubtotalBdt: 400,
        discountBdt: 0,
        deliveryChargeBdt: 60,
        totalBdt: 460,
        advanceRequiredBdt: 0,
        cancelledAt: todayNoonDhaka,
        createdAt: todayNoonDhaka,
      },
    });
    createdOrderIds.push(order4.id);
    await prisma.payment.createMany({
      data: [
        {
          orderId: order4.id,
          method: "BKASH",
          purpose: "ORDER_PAYMENT",
          status: "VERIFIED",
          amountBdt: 400,
          holderType: "PARTNER",
          holderUserId: owner2Id,
          verifiedById: owner1Id,
          verifiedAt: todayNoonDhaka,
          receivedAt: todayNoonDhaka,
          createdAt: todayNoonDhaka,
        },
        {
          orderId: order4.id,
          method: "BKASH",
          purpose: "REFUND",
          status: "REFUNDED",
          amountBdt: 300,
          holderType: "PARTNER",
          holderUserId: owner2Id,
          verifiedById: owner1Id,
          verifiedAt: todayNoonDhaka,
          createdAt: todayNoonDhaka,
        },
        {
          orderId: order4.id,
          method: "CASH",
          purpose: "ORDER_PAYMENT",
          status: "DUE_FROM_CUSTOMER",
          amountBdt: 999, // cancelled -> MUST be excluded from open dues
          holderType: "CUSTOMER_DUE",
          createdAt: todayNoonDhaka,
        },
      ],
    });

    // Order 5 (TODAY): RETURNED — excluded from sales & chart,
    // open DUE_FROM_CUSTOMER 120 MUST remain visible in open dues
    const order5 = await prisma.order.create({
      data: {
        orderNumber: `OVW-${runId}-5`,
        customerId: customer.id,
        channel: "WEBSITE",
        status: "RETURNED",
        deliveryArea: "OUTSIDE_DHAKA",
        shippingName: customer.name,
        shippingPhone: customer.phone,
        shippingAddress: "Sylhet",
        itemsSubtotalBdt: 600,
        discountBdt: 0,
        deliveryChargeBdt: 120,
        totalBdt: 720,
        advanceRequiredBdt: 120,
        returnedAt: todayNoonDhaka,
        createdAt: todayNoonDhaka,
      },
    });
    createdOrderIds.push(order5.id);
    await prisma.payment.create({
      data: {
        orderId: order5.id,
        method: "CASH",
        purpose: "DUE_SETTLEMENT",
        status: "DUE_FROM_CUSTOMER",
        amountBdt: 120,
        holderType: "CUSTOMER_DUE",
        createdAt: todayNoonDhaka,
      },
    });

    // Expenses today: Owner 1 PARTNER_PERSONAL 300 (MATERIALS), Owner 1 BUSINESS_CASH 200 (PACKAGING)
    const expPersonal = await prisma.expense.create({
      data: {
        expenseDate: todayNoonDhaka,
        category: "MATERIALS",
        amountBdt: 300,
        paidByType: "PARTNER_PERSONAL",
        paidByUserId: owner1Id,
        createdById: owner1Id,
        note: `Ovw personal ${runId}`,
      },
    });
    const expCash = await prisma.expense.create({
      data: {
        expenseDate: todayNoonDhaka,
        category: "PACKAGING",
        amountBdt: 200,
        paidByType: "BUSINESS_CASH",
        paidByUserId: owner1Id,
        createdById: owner1Id,
        note: `Ovw cash ${runId}`,
      },
    });
    createdExpenseIds.push(expPersonal.id, expCash.id);

    // Reviews: 1 hidden non-demo, 1 published demo
    const revHidden = await prisma.review.create({
      data: {
        quote: `Hidden review ${runId}`,
        authorName: "Hidden Author",
        isPublished: false,
        isDemo: false,
      },
    });
    const revDemo = await prisma.review.create({
      data: {
        quote: `Demo review ${runId}`,
        authorName: "Demo Author",
        isPublished: true,
        isDemo: true,
      },
    });
    createdReviewIds.push(revHidden.id, revDemo.id);

    // Verify GET /api/admin/overview?range=today
    const todayRes = await request(app)
      .get("/api/admin/overview?range=today")
      .set("Cookie", owner1Cookie);
    expect(todayRes.status).toBe(200);
    const dToday = todayRes.body;

    // Today orders: Order 1 (1020) + Order 3 (500) = 1520 (Order 2 was yesterday 23:30 +06:00; Order 4 cancelled; Order 5 returned)
    expect(dToday.today.ordersCount - baseToday.today.ordersCount).toBe(2);
    expect(
      dToday.today.yesterdayOrdersCount - baseToday.today.yesterdayOrdersCount,
    ).toBe(1);
    expect(dToday.today.salesBdt - baseToday.today.salesBdt).toBe(1520);
    expect(dToday.sales.totalSalesBdt - baseToday.sales.totalSalesBdt).toBe(
      1520,
    );

    // Verify GET /api/admin/overview?range=7d
    const res7d = await request(app)
      .get("/api/admin/overview?range=7d")
      .set("Cookie", owner1Cookie);
    expect(res7d.status).toBe(200);
    const d7 = res7d.body;

    // 7d sales: Order 1 (1020) + Order 2 (800) + Order 3 (500) = 2320
    expect(d7.sales.totalSalesBdt - base7d.sales.totalSalesBdt).toBe(2320);
    expect(d7.sales.channels.storefrontBdt - base7d.sales.channels.storefrontBdt).toBe(1020);
    expect(d7.sales.channels.socialBdt - base7d.sales.channels.socialBdt).toBe(800);
    expect(d7.sales.channels.quickSaleBdt - base7d.sales.channels.quickSaleBdt).toBe(500);

    // Cash flow in 7d:
    // VERIFIED = 1020 (O1) + 350 (O3) + 400 (O4 cancelled!) = 1770
    // REFUNDED = 220 (O1) + 300 (O4 cancelled!) = 520
    // netCollected = 1250
    // expenses = 500 (300 personal + 200 business cash)
    // netCashProfit = 1250 - 500 = 750
    expect(
      d7.cashFlow.verifiedCollectedBdt - base7d.cashFlow.verifiedCollectedBdt,
    ).toBe(1770);
    expect(d7.cashFlow.refundedBdt - base7d.cashFlow.refundedBdt).toBe(520);
    expect(
      d7.cashFlow.netCollectedCashBdt - base7d.cashFlow.netCollectedCashBdt,
    ).toBe(1250);
    expect(
      d7.cashFlow.partnerPersonalExpensesBdt -
        base7d.cashFlow.partnerPersonalExpensesBdt,
    ).toBe(300);
    expect(
      d7.cashFlow.businessCashExpensesBdt -
        base7d.cashFlow.businessCashExpensesBdt,
    ).toBe(200);
    expect(
      d7.cashFlow.netCashProfitBdt - base7d.cashFlow.netCashProfitBdt,
    ).toBe(750);

    // Gross margin in 7d:
    // Fully costed orders: Order 1 (product rev 900, COGS 625) + Order 3 (product rev 500, COGS 300)
    // Uncosted: Order 2 (unitCostBdt null)
    // costedRevenueBdt delta = 1400 (strictly excludes Order 1's 120 deliveryChargeBdt!)
    // costedCogsBdt delta = 925, grossMarginBdt delta = 475
    expect(
      d7.cashFlow.grossMargin.costedOrderCount -
        base7d.cashFlow.grossMargin.costedOrderCount,
    ).toBe(2);
    expect(
      d7.cashFlow.grossMargin.uncostedOrderCount -
        base7d.cashFlow.grossMargin.uncostedOrderCount,
    ).toBe(1);
    expect(
      d7.cashFlow.grossMargin.costedRevenueBdt -
        base7d.cashFlow.grossMargin.costedRevenueBdt,
    ).toBe(1400);
    expect(
      d7.cashFlow.grossMargin.costedCogsBdt -
        base7d.cashFlow.grossMargin.costedCogsBdt,
    ).toBe(925);
    expect(
      d7.cashFlow.grossMargin.grossMarginBdt -
        base7d.cashFlow.grossMargin.grossMarginBdt,
    ).toBe(475);

    // Open dues:
    // DUE_FROM_COURIER: Order 2 (600)
    // DUE_FROM_CUSTOMER: Order 3 (150) + Order 5 RETURNED (120) = 270 (Order 4 CANCELLED 999 excluded!)
    expect(d7.dues.dueFromCourierBdt - base7d.dues.dueFromCourierBdt).toBe(600);
    expect(d7.dues.dueFromCustomerBdt - base7d.dues.dueFromCustomerBdt).toBe(
      270,
    );

    // Partner cash held (all-time):
    // Owner 1: verified 1020 - refunded 220 - businessCash 200 = 600 held; personal = 300 separate
    // Owner 2: verified (350 + 400) - refunded 300 - businessCash 0 = 450 held; personal = 0
    const p1 = d7.partners.find(
      (p: { partnerId: string }) => p.partnerId === owner1Id,
    );
    const p2 = d7.partners.find(
      (p: { partnerId: string }) => p.partnerId === owner2Id,
    );
    expect(p1).toBeDefined();
    expect(p1.verifiedCollectedBdt).toBe(1020);
    expect(p1.refundedOutBdt).toBe(220);
    expect(p1.businessCashExpensesBdt).toBe(200);
    expect(p1.netBusinessCashHeldBdt).toBe(600);
    expect(p1.partnerPersonalExpensesBdt).toBe(300);
    expect(Object.keys(p1).sort()).toEqual([
      "businessCashExpensesBdt",
      "netBusinessCashHeldBdt",
      "partnerId",
      "partnerName",
      "partnerPersonalExpensesBdt",
      "refundedOutBdt",
      "verifiedCollectedBdt",
    ]);

    expect(p2).toBeDefined();
    expect(p2.verifiedCollectedBdt).toBe(750);
    expect(p2.refundedOutBdt).toBe(300);
    expect(p2.netBusinessCashHeldBdt).toBe(450);

    // Action queue:
    expect(
      d7.actionQueue.pendingVerificationPaymentsCount -
        base7d.actionQueue.pendingVerificationPaymentsCount,
    ).toBe(1);
    expect(
      d7.actionQueue.pendingVerificationBdt -
        base7d.actionQueue.pendingVerificationBdt,
    ).toBe(200);
    expect(
      d7.actionQueue.confirmedOrdersCount -
        base7d.actionQueue.confirmedOrdersCount,
    ).toBe(1);
    expect(
      d7.actionQueue.inTransitOrdersCount -
        base7d.actionQueue.inTransitOrdersCount,
    ).toBe(1);
    expect(
      d7.actionQueue.pendingDeliveriesCount -
        base7d.actionQueue.pendingDeliveriesCount,
    ).toBe(2);
    expect(
      d7.actionQueue.lowStockCount - base7d.actionQueue.lowStockCount,
    ).toBe(1);
    expect(
      d7.actionQueue.hiddenReviewsCount - base7d.actionQueue.hiddenReviewsCount,
    ).toBe(1);
    expect(
      d7.actionQueue.demoReviewsCount - base7d.actionQueue.demoReviewsCount,
    ).toBe(1);

    // Daily chart buckets: check Dhaka midnight split & refund deduction on Order 1
    const baseTodayBucket = base7d.dailySeries.find(
      (b: { dateDhaka: string }) => b.dateDhaka === todayDhaka,
    );
    const todayBucket = d7.dailySeries.find(
      (b: { dateDhaka: string }) => b.dateDhaka === todayDhaka,
    );
    const baseYesterdayBucket = base7d.dailySeries.find(
      (b: { dateDhaka: string }) => b.dateDhaka === yesterdayDhaka,
    );
    const yesterdayBucket = d7.dailySeries.find(
      (b: { dateDhaka: string }) => b.dateDhaka === yesterdayDhaka,
    );
    // Today bucket: O1 (total 1020, paid=min(1020, 1020-220)=800, pending=220)
    //             + O3 (total 500, paid=350, pending=150) => total=1520, paid=1150, pending=370
    expect(todayBucket.totalSalesBdt - baseTodayBucket.totalSalesBdt).toBe(
      1520,
    );
    expect(todayBucket.paidBdt - baseTodayBucket.paidBdt).toBe(1150);
    expect(todayBucket.pendingBdt - baseTodayBucket.pendingBdt).toBe(370);
    // Yesterday bucket: O2 (total 800, paid=0, pending=800)
    expect(
      yesterdayBucket.totalSalesBdt - baseYesterdayBucket.totalSalesBdt,
    ).toBe(800);
    expect(yesterdayBucket.paidBdt - baseYesterdayBucket.paidBdt).toBe(0);
    expect(yesterdayBucket.pendingBdt - baseYesterdayBucket.pendingBdt).toBe(
      800,
    );

    // Zero leaked PII anywhere in JSON payload
    const rawPayload = JSON.stringify(d7);
    expect(rawPayload).not.toContain(owner1Email);
    expect(rawPayload).not.toContain(owner2Email);
    expect(rawPayload).not.toContain("password");
    expect(rawPayload).not.toContain("twoFactor");
    expect(rawPayload).not.toContain("backupCodes");
  });
});
