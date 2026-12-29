import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { configureTestDatabaseEnv } from "../../auth/__tests__/test-env.js";

// Bind Prisma strictly to TEST_DATABASE_URL before importing app / prisma
configureTestDatabaseEnv();

const { hashPassword } = await import("better-auth/crypto");
const { createApp } = await import("../../app.js");
const { disconnectPrisma, prisma } = await import("../../db/prisma.js");

const TEST_ORIGIN = process.env.CLIENT_ORIGIN ?? "http://localhost:3000";
const TEST_PASSWORD = "Strong-Orders-Test-Pass-2026!";

function toCookieHeader(res: request.Response): string {
  const header = res.headers["set-cookie"];
  if (!header) return "";
  const list = Array.isArray(header) ? header : [header];
  return list
    .map((cookie) => cookie.split(";")[0] ?? "")
    .filter(Boolean)
    .join("; ");
}

describe("Checkout & Orders Backend APIs (/api/orders & /api/admin/orders)", () => {
  const runId = randomUUID().slice(0, 8);
  const createdUserIds: string[] = [];
  const createdProductIds: string[] = [];
  const createdOrderIds: string[] = [];
  const createdCustomerPhones: string[] = [];

  const revalidateSpy = vi.fn<() => void>();

  const app = createApp({
    trustProxyHops: 1,
    publicCheckoutRateLimitMax: 50,
    publicTrackRateLimitMax: 50,
    revalidatePublicProducts: revalidateSpy,
  });

  let ownerCookie = "";
  let ownerUserId = "";
  let memberCookie = "";
  let no2faCookie = "";

  // Test catalog IDs
  let p1V15Id = "";
  let p1V30Id = "";
  let p1TesterId = "";
  let p1BatchAId = "";
  let p1BatchBId = "";

  let lastBottleVariantId = "";
  let lastBottleBatchId = "";

  async function seedUserAndLogin(opts: {
    prefix: string;
    role: "OWNER" | "MEMBER";
    enable2faAfterLogin?: boolean;
  }) {
    const email = `orders-${opts.prefix}-${runId}@la-esperanza.test`;
    const passwordHash = await hashPassword(TEST_PASSWORD);

    const user = await prisma.user.create({
      data: {
        email,
        emailVerified: true,
        name: `Orders ${opts.prefix}`,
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
      .set("X-Forwarded-For", `10.96.0.${createdUserIds.length + 1}`)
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
    // Ensure singleton StoreSettings exists on the test DB
    await prisma.storeSettings.upsert({
      where: { id: 1 },
      update: {},
      create: { id: 1 },
    });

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

    // Product 1: main perfume with 2 batches on 15ml (qty 2 + qty 10 = 12), 30ml (qty 6), tester (qty 10)
    const p1 = await prisma.product.create({
      data: {
        slug: `zeus-ord-${runId}`,
        name: `Zeus ${runId}`,
        inspiredBy: "Sauvage EDP",
        gender: "MEN",
        isActive: true,
        variants: {
          create: [
            {
              sku: `ZEUS-15-${runId}`,
              sizeType: "BOTTLE_15ML",
              sizeLabel: "15 ml",
              priceBdt: 399,
              costBdt: 180,
              stockOnHand: 12,
              stockReserved: 0,
              isActive: true,
            },
            {
              sku: `ZEUS-30-${runId}`,
              sizeType: "BOTTLE_30ML",
              sizeLabel: "30 ml",
              priceBdt: 749,
              costBdt: 310,
              stockOnHand: 6,
              stockReserved: 0,
              isActive: true,
            },
            {
              sku: `ZEUS-15T-${runId}`,
              sizeType: "TESTER_1_5ML",
              sizeLabel: "1.5 ml Tester",
              priceBdt: 69,
              costBdt: 25,
              stockOnHand: 10,
              stockReserved: 0,
              isActive: true,
            },
          ],
        },
      },
      include: { variants: true },
    });
    createdProductIds.push(p1.id);
    p1V15Id = p1.variants.find((v) => v.sizeType === "BOTTLE_15ML")!.id;
    p1V30Id = p1.variants.find((v) => v.sizeType === "BOTTLE_30ML")!.id;
    p1TesterId = p1.variants.find((v) => v.sizeType === "TESTER_1_5ML")!.id;

    // Older batch A (qty 2) and newer batch B (qty 10) for FIFO multi-batch split test
    const batchA = await prisma.batch.create({
      data: {
        batchNumber: `ZEUS-15-A-${runId}`,
        variantId: p1V15Id,
        initialQty: 2,
        remainingQty: 2,
        filledAt: new Date("2026-12-01T00:00:00.000Z"),
        createdById: ownerUserId,
      },
    });
    const batchB = await prisma.batch.create({
      data: {
        batchNumber: `ZEUS-15-B-${runId}`,
        variantId: p1V15Id,
        initialQty: 10,
        remainingQty: 10,
        filledAt: new Date("2026-12-15T00:00:00.000Z"),
        createdById: ownerUserId,
      },
    });
    p1BatchAId = batchA.id;
    p1BatchBId = batchB.id;

    await prisma.batch.create({
      data: {
        batchNumber: `ZEUS-30-A-${runId}`,
        variantId: p1V30Id,
        initialQty: 6,
        remainingQty: 6,
        filledAt: new Date("2026-12-10T00:00:00.000Z"),
        createdById: ownerUserId,
      },
    });

    await prisma.batch.create({
      data: {
        batchNumber: `ZEUS-T-A-${runId}`,
        variantId: p1TesterId,
        initialQty: 10,
        remainingQty: 10,
        filledAt: new Date("2026-12-10T00:00:00.000Z"),
        createdById: ownerUserId,
      },
    });

    // Product 2: single last bottle (stockOnHand = 1) for concurrent race test
    const p2 = await prisma.product.create({
      data: {
        slug: `last-bottle-${runId}`,
        name: `Velour ${runId}`,
        inspiredBy: "YSL Libre",
        gender: "WOMEN",
        isActive: true,
        variants: {
          create: [
            {
              sku: `VEL-15-${runId}`,
              sizeType: "BOTTLE_15ML",
              sizeLabel: "15 ml",
              priceBdt: 399,
              costBdt: 190,
              stockOnHand: 1,
              stockReserved: 0,
              isActive: true,
            },
          ],
        },
      },
      include: { variants: true },
    });
    createdProductIds.push(p2.id);
    lastBottleVariantId = p2.variants[0]!.id;

    const lbBatch = await prisma.batch.create({
      data: {
        batchNumber: `VEL-15-A-${runId}`,
        variantId: lastBottleVariantId,
        initialQty: 1,
        remainingQty: 1,
        filledAt: new Date("2026-12-20T00:00:00.000Z"),
        createdById: ownerUserId,
      },
    });
    lastBottleBatchId = lbBatch.id;
  });

  afterAll(async () => {
    const orderIds = [...createdOrderIds];
    if (createdCustomerPhones.length > 0) {
      const ordersByPhone = await prisma.order.findMany({
        where: { shippingPhone: { in: createdCustomerPhones } },
        select: { id: true },
      });
      for (const o of ordersByPhone) {
        if (!orderIds.includes(o.id)) orderIds.push(o.id);
      }
    }

    if (orderIds.length > 0) {
      const payments = await prisma.payment.findMany({
        where: { orderId: { in: orderIds } },
        select: { id: true },
      });
      const paymentIds = payments.map((p) => p.id);

      await prisma.auditLog.deleteMany({
        where: {
          OR: [
            { entityId: { in: orderIds } },
            ...(paymentIds.length > 0 ? [{ entityId: { in: paymentIds } }] : []),
          ],
        },
      });
      await prisma.stockMovement.deleteMany({
        where: { orderId: { in: orderIds } },
      });
      await prisma.payment.deleteMany({
        where: { orderId: { in: orderIds } },
      });
      await prisma.order.deleteMany({
        where: { id: { in: orderIds } },
      });
    }

    if (createdCustomerPhones.length > 0) {
      await prisma.customer.deleteMany({
        where: { phone: { in: createdCustomerPhones } },
      });
    }

    if (createdProductIds.length > 0) {
      const variants = await prisma.productVariant.findMany({
        where: { productId: { in: createdProductIds } },
        select: { id: true },
      });
      const variantIds = variants.map((v) => v.id);
      if (variantIds.length > 0) {
        await prisma.stockMovement.deleteMany({
          where: { variantId: { in: variantIds } },
        });
        await prisma.batch.deleteMany({
          where: { variantId: { in: variantIds } },
        });
        await prisma.productVariant.deleteMany({
          where: { id: { in: variantIds } },
        });
      }
      await prisma.product.deleteMany({
        where: { id: { in: createdProductIds } },
      });
    }

    if (createdUserIds.length > 0) {
      await prisma.auditLog.deleteMany({
        where: { actorUserId: { in: createdUserIds } },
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
    }

    await disconnectPrisma();
  });

  function makePhone(suffix4: string): string {
    const phone = `0171234${suffix4}`;
    if (!createdCustomerPhones.includes(phone)) {
      createdCustomerPhones.push(phone);
    }
    return phone;
  }

  it("prevents concurrent overselling of the last bottle and triggers public-products revalidation", async () => {
    revalidateSpy.mockClear();

    const phoneA = makePhone("1001");
    const phoneB = makePhone("1002");

    const buildBody = (phone: string) => ({
      shipping: {
        firstName: "Ayman",
        lastName: "Tester",
        phone,
        address: "House 10, Road 4",
        district: "Dhaka",
        thana: "Dhanmondi",
      },
      deliveryArea: "INSIDE_DHAKA",
      items: [{ variantId: lastBottleVariantId, quantity: 1 }],
      payment: {
        method: "COD",
        walletProvider: null,
        timing: "ON_DELIVERY",
        senderNumber: null,
        transactionId: null,
      },
    });

    const [resA, resB] = await Promise.all([
      request(app)
        .post("/api/orders")
        .set("Idempotency-Key", `race-a-${runId}-123456`)
        .set("X-Forwarded-For", "10.97.0.1")
        .send(buildBody(phoneA)),
      request(app)
        .post("/api/orders")
        .set("Idempotency-Key", `race-b-${runId}-123456`)
        .set("X-Forwarded-For", "10.97.0.2")
        .send(buildBody(phoneB)),
    ]);

    const statuses = [resA.status, resB.status].sort((a, b) => a - b);
    expect(statuses).toEqual([201, 409]);

    const winner = resA.status === 201 ? resA : resB;
    const loser = resA.status === 409 ? resA : resB;

    expect(loser.body.code).toBe("INSUFFICIENT_STOCK");
    // Public error must not leak exact stock counts
    expect(String(loser.body.error)).not.toMatch(/Available:/i);

    expect(winner.body.order.orderNumber).toMatch(
      /^LE-\d{6}-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{4}$/,
    );
    expect(winner.body.order.pricing.totalBdt).toBe(399 + 60);
    // Safe confirmation omits internal fields
    expect(winner.body.order.id).toBeUndefined();
    expect(winner.body.order.customerId).toBeUndefined();
    expect(winner.body.order.adminNote).toBeUndefined();

    const variant = await prisma.productVariant.findUniqueOrThrow({
      where: { id: lastBottleVariantId },
    });
    expect(variant.stockOnHand).toBe(1);
    expect(variant.stockReserved).toBe(1);
    expect(revalidateSpy).toHaveBeenCalledTimes(1);

    // Record winning order ID and cancel it later to verify availability restoration
    const winningOrder = await prisma.order.findUniqueOrThrow({
      where: { orderNumber: winner.body.order.orderNumber },
    });
    createdOrderIds.push(winningOrder.id);

    // Cancel via admin -> restores available stock from 0 to 1 and triggers revalidation again
    revalidateSpy.mockClear();
    const cancelRes = await request(app)
      .patch(`/api/admin/orders/${winningOrder.id}/status`)
      .set("Origin", TEST_ORIGIN)
      .set("Cookie", ownerCookie)
      .send({
        status: "CANCELLED",
        reason: "Customer cancelled before confirmation",
      });

    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.order.status).toBe("CANCELLED");
    expect(cancelRes.body.stockAvailabilityChanged).toBe(true);
    expect(revalidateSpy).toHaveBeenCalledTimes(1);

    const restoredVariant = await prisma.productVariant.findUniqueOrThrow({
      where: { id: lastBottleVariantId },
    });
    expect(restoredVariant.stockOnHand).toBe(1);
    expect(restoredVariant.stockReserved).toBe(0);

    const batchCheck = await prisma.batch.findUniqueOrThrow({
      where: { id: lastBottleBatchId },
    });
    expect(batchCheck.remainingQty).toBe(1);
  });

  it("replays identical idempotent requests and rejects mismatched payloads with 409", async () => {
    const phone = makePhone("2001");
    const key = `idem-test-${runId}-abcdef`;

    const payload = {
      shipping: {
        firstName: "Nadia",
        lastName: "Islam",
        phone: `+880 1712-342001`,
        address: "House 22, Road 7",
        district: "Dhaka",
        thana: "Uttara",
      },
      deliveryArea: "INSIDE_DHAKA",
      items: [{ variantId: p1V30Id, quantity: 1 }],
      payment: {
        method: "COD",
        walletProvider: null,
        timing: "ON_DELIVERY",
        senderNumber: null,
        transactionId: null,
      },
    };

    const first = await request(app)
      .post("/api/orders")
      .set("Idempotency-Key", key)
      .set("X-Forwarded-For", "10.97.0.10")
      .send(payload);

    expect(first.status).toBe(201);
    expect(first.body.replayed).toBe(false);
    expect(first.body.order.shipping.phone).toBe(phone);

    const replay = await request(app)
      .post("/api/orders")
      .set("Idempotency-Key", key)
      .set("X-Forwarded-For", "10.97.0.10")
      .send(payload);

    expect(replay.status).toBe(200);
    expect(replay.body.replayed).toBe(true);
    expect(replay.body.order.orderNumber).toBe(first.body.order.orderNumber);

    // Stock reserved only ONCE (qty 1, not 2)
    const v30 = await prisma.productVariant.findUniqueOrThrow({
      where: { id: p1V30Id },
    });
    expect(v30.stockReserved).toBe(1);

    // Reusing key with different quantity must fail with 409 IDEMPOTENCY_KEY_CONFLICT
    const conflict = await request(app)
      .post("/api/orders")
      .set("Idempotency-Key", key)
      .set("X-Forwarded-For", "10.97.0.10")
      .send({
        ...payload,
        items: [{ variantId: p1V30Id, quantity: 2 }],
      });

    expect(conflict.status).toBe(409);
    expect(conflict.body.code).toBe("IDEMPOTENCY_KEY_CONFLICT");

    const saved = await prisma.order.findUniqueOrThrow({
      where: { orderNumber: first.body.order.orderNumber },
    });
    createdOrderIds.push(saved.id);
  });

  it("enforces server pricing, tampering rejection, bundles, free testers, district checks, duplicate txId, and customer preservation", async () => {
    const phone = makePhone("3001");

    // Pre-seed customer with admin-saved name and note to verify checkout does NOT overwrite them
    await prisma.customer.create({
      data: {
        phone,
        name: "Admin Saved Name",
        notes: "VIP repeat customer",
      },
    });

    // 1. Price tampering rejected by strict schema
    const tampered = await request(app)
      .post("/api/orders")
      .set("Idempotency-Key", `tamper-${runId}-123456`)
      .send({
        shipping: {
          firstName: "Fake",
          lastName: "Buyer",
          phone,
          address: "House 5, Road 1",
          district: "Dhaka",
          thana: "Mirpur",
        },
        deliveryArea: "INSIDE_DHAKA",
        items: [{ variantId: p1V15Id, quantity: 1 }],
        totalBdt: 1,
        payment: {
          method: "COD",
          walletProvider: null,
          timing: "ON_DELIVERY",
          senderNumber: null,
          transactionId: null,
        },
      });
    expect(tampered.status).toBe(400);
    expect(tampered.body.code).toBe("VALIDATION_ERROR");

    // 2. INSIDE_DHAKA with non-Dhaka district rejected
    const badDistrict = await request(app)
      .post("/api/orders")
      .set("Idempotency-Key", `baddist-${runId}-123456`)
      .send({
        shipping: {
          firstName: "Tariq",
          lastName: "Hasan",
          phone,
          address: "Agrabad Commercial Area",
          district: "Chattogram",
          thana: "Agrabad",
        },
        deliveryArea: "INSIDE_DHAKA",
        items: [{ variantId: p1V15Id, quantity: 1 }],
        payment: {
          method: "COD",
          walletProvider: null,
          timing: "ON_DELIVERY",
          senderNumber: null,
          transactionId: null,
        },
      });
    expect(badDistrict.status).toBe(400);

    // 3. Standalone testers below minimum (2 < 3) rejected on delivery order
    const tooFewTesters = await request(app)
      .post("/api/orders")
      .set("Idempotency-Key", `mintester-${runId}-123456`)
      .send({
        shipping: {
          firstName: "Tariq",
          lastName: "Hasan",
          phone,
          address: "House 9, Road 2",
          district: "Dhaka",
          thana: "Banani",
        },
        deliveryArea: "INSIDE_DHAKA",
        items: [{ variantId: p1TesterId, quantity: 2 }],
        payment: {
          method: "COD",
          walletProvider: null,
          timing: "ON_DELIVERY",
          senderNumber: null,
          transactionId: null,
        },
      });
    expect(tooFewTesters.status).toBe(400);
    expect(tooFewTesters.body.code).toBe("MIN_STANDALONE_TESTERS");

    // 4. Outside Dhaka without advance payment rejected
    const noAdvance = await request(app)
      .post("/api/orders")
      .set("Idempotency-Key", `noadv-${runId}-123456`)
      .send({
        shipping: {
          firstName: "Tariq",
          lastName: "Hasan",
          phone,
          address: "Savar Bazar Road",
          district: "Dhaka",
          thana: "Savar",
        },
        deliveryArea: "OUTSIDE_DHAKA",
        items: [{ variantId: p1V15Id, quantity: 1 }],
        payment: {
          method: "COD",
          walletProvider: null,
          timing: "ON_DELIVERY",
          senderNumber: null,
          transactionId: null,
        },
      });
    expect(noAdvance.status).toBe(400);
    expect(noAdvance.body.code).toBe("ADVANCE_PAYMENT_REQUIRED");

    // 5. Pick any 3 (15ml) + 2 free testers rejected (max 1 allowed)
    const tooManyFree = await request(app)
      .post("/api/orders")
      .set("Idempotency-Key", `toomanyfree-${runId}-123456`)
      .send({
        shipping: {
          firstName: "Tariq",
          lastName: "Hasan",
          phone,
          address: "Savar Bazar Road",
          district: "Dhaka",
          thana: "Savar",
        },
        deliveryArea: "OUTSIDE_DHAKA",
        bundles: [
          {
            bundleType: "PICK_3_15ML",
            items: [{ variantId: p1V15Id, quantity: 3 }],
          },
        ],
        freeTesters: [{ variantId: p1TesterId, quantity: 2 }],
        payment: {
          method: "COD",
          walletProvider: "BKASH",
          timing: "ADVANCE_DELIVERY",
          senderNumber: "008801712343001",
          transactionId: `tx-${runId}-01`,
        },
      });
    expect(tooManyFree.status).toBe(400);
    expect(tooManyFree.body.code).toBe("FREE_TESTER_LIMIT_EXCEEDED");

    // 6. Valid Pick any 3 (15ml) + 1 free tester + Outside Dhaka (Dhaka/Savar) bKash advance
    const txId = `bk-${runId}-99`;
    const validBundleOrder = await request(app)
      .post("/api/orders")
      .set("Idempotency-Key", `bundle-ok-${runId}-123456`)
      .send({
        shipping: {
          firstName: "Tariq",
          lastName: "Hasan",
          phone: "008801712343001",
          address: "Savar Bazar Road",
          district: "Dhaka",
          thana: "Savar",
        },
        deliveryArea: "OUTSIDE_DHAKA",
        bundles: [
          {
            bundleType: "PICK_3_15ML",
            items: [{ variantId: p1V15Id, quantity: 3 }],
          },
        ],
        freeTesters: [{ variantId: p1TesterId, quantity: 1 }],
        payment: {
          method: "COD",
          walletProvider: "BKASH",
          timing: "ADVANCE_DELIVERY",
          senderNumber: "+880 1712-343001",
          transactionId: txId,
        },
      });

    expect(validBundleOrder.status).toBe(201);
    expect(validBundleOrder.body.order.pricing).toEqual({
      itemsSubtotalBdt: 1099,
      discountBdt: 0,
      deliveryChargeBdt: 120,
      totalBdt: 1219,
      advanceRequiredBdt: 120,
      amountDueNowBdt: 120,
      amountOnDeliveryBdt: 1099,
    });
    expect(validBundleOrder.body.order.payment.status).toBe(
      "PENDING_VERIFICATION",
    );
    expect(validBundleOrder.body.order.payment.transactionId).toBe(
      txId.replace(/[\s-]+/g, "").toUpperCase(),
    );

    const savedOrder = await prisma.order.findUniqueOrThrow({
      where: { orderNumber: validBundleOrder.body.order.orderNumber },
      include: { payments: true },
    });
    createdOrderIds.push(savedOrder.id);

    // Admin-saved customer name & notes were NOT overwritten
    const preservedCustomer = await prisma.customer.findUniqueOrThrow({
      where: { phone },
    });
    expect(preservedCustomer.name).toBe("Admin Saved Name");
    expect(preservedCustomer.notes).toBe("VIP repeat customer");

    // 7. Reusing same normalized transactionId on a new order rejected with 409 DUPLICATE_TRANSACTION_ID
    const dupTx = await request(app)
      .post("/api/orders")
      .set("Idempotency-Key", `duptx-${runId}-123456`)
      .send({
        shipping: {
          firstName: "Another",
          lastName: "Buyer",
          phone: makePhone("3002"),
          address: "House 1, Road 1",
          district: "Dhaka",
          thana: "Gulshan",
        },
        deliveryArea: "INSIDE_DHAKA",
        items: [{ variantId: p1V15Id, quantity: 1 }],
        payment: {
          method: "BKASH",
          walletProvider: "BKASH",
          timing: "FULL",
          senderNumber: "01712343002",
          transactionId: txId.toUpperCase(),
        },
      });
    expect(dupTx.status).toBe(409);
    expect(dupTx.body.code).toBe("DUPLICATE_TRANSACTION_ID");

    // 8. Public order tracking: matching phone works, wrong phone returns identical 404
    const trackOk = await request(app)
      .get("/api/orders/track")
      .query({
        orderNumber: savedOrder.orderNumber.toLowerCase(),
        phone: "+880 1712-343001",
      });
    expect(trackOk.status).toBe(200);
    expect(trackOk.body.order.orderNumber).toBe(savedOrder.orderNumber);
    expect(trackOk.body.order.status).toBe("NEW");
    expect(trackOk.body.order.shippingAddress).toBeUndefined();
    expect(trackOk.body.order.payments).toBeUndefined();

    const trackWrongPhone = await request(app)
      .get("/api/orders/track")
      .query({ orderNumber: savedOrder.orderNumber, phone: "01799999999" });
    const trackUnknown = await request(app)
      .get("/api/orders/track")
      .query({ orderNumber: "LE-999999-XXXX", phone: "01799999999" });

    expect(trackWrongPhone.status).toBe(404);
    expect(trackUnknown.status).toBe(404);
    expect(trackWrongPhone.body).toEqual(trackUnknown.body);

    // 9. Admin Outside Dhaka confirmation gate: blocked until advance payment is verified
    const confirmBlocked = await request(app)
      .patch(`/api/admin/orders/${savedOrder.id}/status`)
      .set("Origin", TEST_ORIGIN)
      .set("Cookie", ownerCookie)
      .send({ status: "CONFIRMED" });
    expect(confirmBlocked.status).toBe(409);
    expect(confirmBlocked.body.code).toBe("ADVANCE_PAYMENT_UNVERIFIED");

    // Verify advance payment with receiving partner
    const paymentId = savedOrder.payments[0]!.id;
    const verifyRes = await request(app)
      .patch(`/api/admin/orders/${savedOrder.id}/payments/${paymentId}/verify`)
      .set("Origin", TEST_ORIGIN)
      .set("Cookie", ownerCookie)
      .send({
        decision: "VERIFY",
        receivedByPartnerId: ownerUserId,
        note: "Confirmed in bKash statement",
      });
    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.order.paymentSummary.paidBdt).toBe(120);

    // Now CONFIRMED -> PACKED -> SENT_TO_PATHAO (splits 3x 15ml across batchA=2 and batchB=1 FIFO!) -> DELIVERED -> RETURNED
    const confirmOk = await request(app)
      .patch(`/api/admin/orders/${savedOrder.id}/status`)
      .set("Origin", TEST_ORIGIN)
      .set("Cookie", ownerCookie)
      .send({ status: "CONFIRMED" });
    expect(confirmOk.status).toBe(200);

    const packedOk = await request(app)
      .patch(`/api/admin/orders/${savedOrder.id}/status`)
      .set("Origin", TEST_ORIGIN)
      .set("Cookie", ownerCookie)
      .send({ status: "PACKED" });
    expect(packedOk.status).toBe(200);

    const dispatchOk = await request(app)
      .patch(`/api/admin/orders/${savedOrder.id}/status`)
      .set("Origin", TEST_ORIGIN)
      .set("Cookie", ownerCookie)
      .send({
        status: "SENT_TO_PATHAO",
        courierName: "Pathao",
        trackingNumber: `PTH-${runId}`,
      });
    expect(dispatchOk.status).toBe(200);

    const batchAAfter = await prisma.batch.findUniqueOrThrow({
      where: { id: p1BatchAId },
    });
    const batchBAfter = await prisma.batch.findUniqueOrThrow({
      where: { id: p1BatchBId },
    });
    expect(batchAAfter.remainingQty).toBe(0); // FIFO depleted older batch first
    expect(batchBAfter.remainingQty).toBe(9); // Took remaining 1 from newer batch

    const v15AfterDispatch = await prisma.productVariant.findUniqueOrThrow({
      where: { id: p1V15Id },
    });
    expect(v15AfterDispatch.stockOnHand).toBe(9);
    expect(v15AfterDispatch.stockReserved).toBe(0);

    // DELIVERED auto-creates DUE_FROM_COURIER for remaining 1099 COD
    const deliveredOk = await request(app)
      .patch(`/api/admin/orders/${savedOrder.id}/status`)
      .set("Origin", TEST_ORIGIN)
      .set("Cookie", ownerCookie)
      .send({ status: "DELIVERED" });
    expect(deliveredOk.status).toBe(200);
    expect(deliveredOk.body.order.paymentSummary.dueFromCourierBdt).toBe(1099);

    // RETURNED voids courier due and does NOT auto-restock until explicit return-inspect
    const returnedOk = await request(app)
      .patch(`/api/admin/orders/${savedOrder.id}/status`)
      .set("Origin", TEST_ORIGIN)
      .set("Cookie", ownerCookie)
      .send({ status: "RETURNED", reason: "Customer refused parcel" });
    expect(returnedOk.status).toBe(200);
    expect(returnedOk.body.order.paymentSummary.dueFromCourierBdt).toBe(0);

    const v15BeforeInspect = await prisma.productVariant.findUniqueOrThrow({
      where: { id: p1V15Id },
    });
    expect(v15BeforeInspect.stockOnHand).toBe(9); // Not auto-restocked!

    // Inspect the 2 units from batchA: 1 RESELLABLE + 1 DAMAGED
    const bundleItem = dispatchOk.body.order.items.find(
      (i: { variantId: string }) => i.variantId === p1V15Id,
    );
    const oibA = bundleItem.batches.find(
      (b: { batchId: string }) => b.batchId === p1BatchAId,
    );

    const inspectRes = await request(app)
      .post(`/api/admin/orders/${savedOrder.id}/return-inspect`)
      .set("Origin", TEST_ORIGIN)
      .set("Cookie", ownerCookie)
      .send({
        inspections: [
          {
            orderItemBatchId: oibA.id,
            disposition: "RESELLABLE",
            quantity: 1,
          },
          {
            orderItemBatchId: oibA.id,
            disposition: "DAMAGED",
            quantity: 1,
            reason: "Broken sprayer during return transit",
          },
        ],
      });
    expect(inspectRes.status).toBe(200);

    const batchAAfterInspect = await prisma.batch.findUniqueOrThrow({
      where: { id: p1BatchAId },
    });
    const v15AfterInspect = await prisma.productVariant.findUniqueOrThrow({
      where: { id: p1V15Id },
    });
    expect(batchAAfterInspect.remainingQty).toBe(1);
    expect(v15AfterInspect.stockOnHand).toBe(10); // 9 + 1 resellable (damaged stays deducted)
  });

  it("enforces admin auth/CSRF refusals and handles paid anonymous & due quick sales with floored % discount", async () => {
    // 1. Auth & CSRF refusals
    const guestRes = await request(app).get("/api/admin/orders");
    expect(guestRes.status).toBe(401);

    const memberRes = await request(app)
      .get("/api/admin/orders")
      .set("Cookie", memberCookie);
    expect(memberRes.status).toBe(403);

    const no2faRes = await request(app)
      .get("/api/admin/orders")
      .set("Cookie", no2faCookie);
    expect(no2faRes.status).toBe(403);

    const badOriginRes = await request(app)
      .post("/api/admin/orders")
      .set("Origin", "https://evil.example.com")
      .set("Cookie", ownerCookie)
      .send({});
    expect(badOriginRes.status).toBe(403);

    // 2. Paid anonymous QUICK_SALE with 1 standalone tester (allowed on quick sale) + 10% discount floored
    // 399 + 69 = 468; floor(468 * 10 / 100) = 46; total = 422
    const anonQuickSale = await request(app)
      .post("/api/admin/orders")
      .set("Origin", TEST_ORIGIN)
      .set("Cookie", ownerCookie)
      .set("Idempotency-Key", `qs-anon-${runId}-123456`)
      .send({
        channel: "QUICK_SALE",
        deliveryArea: "IN_PERSON",
        items: [
          { variantId: p1V15Id, quantity: 1 },
          { variantId: p1TesterId, quantity: 1 },
        ],
        discount: { type: "PERCENT", value: 10 },
        payment: {
          mode: "PAID",
          method: "CASH",
          receivedByPartnerId: ownerUserId,
        },
      });

    expect(anonQuickSale.status).toBe(201);
    expect(anonQuickSale.body.order.status).toBe("DELIVERED");
    expect(anonQuickSale.body.order.customer).toBeNull();
    expect(anonQuickSale.body.order.itemsSubtotalBdt).toBe(468);
    expect(anonQuickSale.body.order.discountBdt).toBe(46);
    expect(anonQuickSale.body.order.totalBdt).toBe(422);
    expect(anonQuickSale.body.order.paymentSummary.overallStatus).toBe("PAID");
    createdOrderIds.push(anonQuickSale.body.order.id);

    // 3. Due QUICK_SALE without customer rejected
    const dueNoCustomer = await request(app)
      .post("/api/admin/orders")
      .set("Origin", TEST_ORIGIN)
      .set("Cookie", ownerCookie)
      .set("Idempotency-Key", `qs-due-bad-${runId}-123456`)
      .send({
        channel: "QUICK_SALE",
        deliveryArea: "IN_PERSON",
        items: [{ variantId: p1TesterId, quantity: 1 }],
        payment: {
          mode: "DUE_FROM_CUSTOMER",
          method: "CASH",
        },
      });
    expect(dueNoCustomer.status).toBe(400);

    // 4. Due QUICK_SALE with customer succeeds and can be settled into partner custody
    const duePhone = makePhone("4001");
    const dueQuickSale = await request(app)
      .post("/api/admin/orders")
      .set("Origin", TEST_ORIGIN)
      .set("Cookie", ownerCookie)
      .set("Idempotency-Key", `qs-due-ok-${runId}-123456`)
      .send({
        channel: "QUICK_SALE",
        deliveryArea: "IN_PERSON",
        customer: { name: "Rafiq Friend", phone: duePhone },
        items: [{ variantId: p1TesterId, quantity: 1 }],
        payment: {
          mode: "DUE_FROM_CUSTOMER",
          method: "CASH",
        },
      });
    expect(dueQuickSale.status).toBe(201);
    expect(dueQuickSale.body.order.paymentSummary.overallStatus).toBe(
      "DUE_FROM_CUSTOMER",
    );
    createdOrderIds.push(dueQuickSale.body.order.id);

    const duePaymentId = dueQuickSale.body.order.payments[0].id;
    const settleRes = await request(app)
      .patch(
        `/api/admin/orders/${dueQuickSale.body.order.id}/payments/${duePaymentId}/settle`,
      )
      .set("Origin", TEST_ORIGIN)
      .set("Cookie", ownerCookie)
      .send({
        receivedByPartnerId: ownerUserId,
        method: "CASH",
        notes: "Paid in full next day",
      });
    expect(settleRes.status).toBe(200);
    expect(settleRes.body.order.paymentSummary.overallStatus).toBe("PAID");
  });

  it("rate limits public checkout and order tracking requests", async () => {
    const tightApp = createApp({
      trustProxyHops: 0,
      publicCheckoutRateLimitMax: 2,
      publicTrackRateLimitMax: 2,
    });

    for (let i = 0; i < 2; i += 1) {
      await request(tightApp)
        .get("/api/orders/track")
        .set("X-Forwarded-For", `203.0.113.${i + 1}`)
        .query({ orderNumber: "LE-999999-XXXX", phone: "01799999999" });
    }
    const limitedTrack = await request(tightApp)
      .get("/api/orders/track")
      .set("X-Forwarded-For", "203.0.113.99")
      .query({ orderNumber: "LE-999999-XXXX", phone: "01799999999" });
    expect(limitedTrack.status).toBe(429);
    expect(limitedTrack.body.code).toBe("RATE_LIMIT_EXCEEDED");

    for (let i = 0; i < 2; i += 1) {
      await request(tightApp)
        .post("/api/orders")
        .set("X-Forwarded-For", `198.51.100.${i + 1}`)
        .send({});
    }
    const limitedCheckout = await request(tightApp)
      .post("/api/orders")
      .set("X-Forwarded-For", "198.51.100.99")
      .send({});
    expect(limitedCheckout.status).toBe(429);
    expect(limitedCheckout.body.code).toBe("RATE_LIMIT_EXCEEDED");
  });

  it("enforces Order_idempotency_pair_check at the database level and rejects whitespace in idempotencyKey", async () => {
    // Rejects (validKey, NULL)
    await expect(
      prisma.order.create({
        data: {
          orderNumber: `LE-CHK-1-${runId}`,
          channel: "QUICK_SALE",
          status: "DELIVERED",
          deliveryArea: "IN_PERSON",
          itemsSubtotalBdt: 399,
          discountBdt: 0,
          deliveryChargeBdt: 0,
          totalBdt: 399,
          idempotencyKey: `key-no-hash-${runId}`,
          idempotencyHash: null,
        },
      }),
    ).rejects.toThrow(/Order_idempotency_pair_check/);

    // Rejects (NULL, 'hash')
    await expect(
      prisma.order.create({
        data: {
          orderNumber: `LE-CHK-2-${runId}`,
          channel: "QUICK_SALE",
          status: "DELIVERED",
          deliveryArea: "IN_PERSON",
          itemsSubtotalBdt: 399,
          discountBdt: 0,
          deliveryChargeBdt: 0,
          totalBdt: 399,
          idempotencyKey: null,
          idempotencyHash: "orphan-hash-value",
        },
      }),
    ).rejects.toThrow(/Order_idempotency_pair_check/);

    // Rejects short key (< 8 chars)
    await expect(
      prisma.order.create({
        data: {
          orderNumber: `LE-CHK-3-${runId}`,
          channel: "QUICK_SALE",
          status: "DELIVERED",
          deliveryArea: "IN_PERSON",
          itemsSubtotalBdt: 399,
          discountBdt: 0,
          deliveryChargeBdt: 0,
          totalBdt: 399,
          idempotencyKey: "short",
          idempotencyHash: "abc123",
        },
      }),
    ).rejects.toThrow(/Order_idempotency_pair_check/);

    // Rejects whitespace/tabs/newlines inside idempotencyKey via Zod schema
    const wsKeyRes = await request(app)
      .post("/api/orders")
      .set("X-Forwarded-For", "10.97.0.55")
      .send({
        idempotencyKey: "bad\tkey\nwith space",
        shipping: {
          firstName: "Ayman",
          lastName: "Tester",
          phone: makePhone("5001"),
          address: "House 1, Road 1",
          district: "Dhaka",
          thana: "Banani",
        },
        deliveryArea: "INSIDE_DHAKA",
        items: [{ variantId: p1V15Id, quantity: 1 }],
        payment: {
          method: "COD",
          walletProvider: null,
          timing: "ON_DELIVERY",
          senderNumber: null,
          transactionId: null,
        },
      });
    expect(wsKeyRes.status).toBe(400);
    expect(wsKeyRes.body.code).toBe("VALIDATION_ERROR");
  });

  it("exposes owner-only GET /api/admin/orders/meta with minimal partner fields, storeSettings, and active variants", async () => {
    const guestRes = await request(app).get("/api/admin/orders/meta");
    expect(guestRes.status).toBe(401);

    const memberRes = await request(app)
      .get("/api/admin/orders/meta")
      .set("Cookie", memberCookie);
    expect(memberRes.status).toBe(403);

    const no2faRes = await request(app)
      .get("/api/admin/orders/meta")
      .set("Cookie", no2faCookie);
    expect(no2faRes.status).toBe(403);

    const okRes = await request(app)
      .get("/api/admin/orders/meta")
      .set("Cookie", ownerCookie);
    expect(okRes.status).toBe(200);
    expect(okRes.headers["cache-control"]).toBe("no-store");

    // Partner projection must only contain { id, name }
    expect(Array.isArray(okRes.body.availablePartners)).toBe(true);
    const matchedPartner = okRes.body.availablePartners.find(
      (p: Record<string, unknown>) => p.id === ownerUserId,
    );
    expect(matchedPartner).toBeDefined();
    expect(Object.keys(matchedPartner).sort()).toEqual(["id", "name"]);

    // StoreSettings present
    expect(okRes.body.storeSettings).toMatchObject({
      deliveryInsideDhakaBdt: expect.any(Number),
      deliveryOutsideDhakaBdt: expect.any(Number),
      requireAdvanceOutsideDhaka: expect.any(Boolean),
      bundle3x15mlPriceBdt: expect.any(Number),
      bundle3x30mlPriceBdt: expect.any(Number),
      minStandaloneTesters: expect.any(Number),
    });

    // Active variant with live price, availability, and FIFO batches
    const v15 = okRes.body.variants.find(
      (v: { variantId: string }) => v.variantId === p1V15Id,
    );
    expect(v15).toBeDefined();
    expect(v15.priceBdt).toBe(399);
    expect(typeof v15.availableStock).toBe("number");
    expect(Array.isArray(v15.batches)).toBe(true);
  });
});
