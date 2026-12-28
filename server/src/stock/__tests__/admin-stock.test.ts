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
const TEST_PASSWORD = "Strong-Stock-Test-Pass-2026!";

function toCookieHeader(res: request.Response): string {
  const header = res.headers["set-cookie"];
  if (!header) return "";
  const list = Array.isArray(header) ? header : [header];
  return list
    .map((cookie) => cookie.split(";")[0] ?? "")
    .filter(Boolean)
    .join("; ");
}

describe("Admin Stock API (/api/admin/stock)", () => {
  const runId = randomUUID().slice(0, 8);
  const createdUserIds: string[] = [];
  const createdProductIds: string[] = [];
  const app = createApp({ trustProxyHops: 1 });

  let ownerCookie = "";
  let ownerUserId = "";
  let memberCookie = "";
  let no2faCookie = "";

  let activeProductId = "";
  let variant15Id = "";
  let variant30Id = "";
  let disabledTesterId = "";
  let inactiveProductId = "";

  async function seedUserAndLogin(opts: {
    prefix: string;
    role: "OWNER" | "MEMBER";
    enable2faAfterLogin?: boolean;
  }) {
    const email = `stock-${opts.prefix}-${runId}@la-esperanza.test`;
    const passwordHash = await hashPassword(TEST_PASSWORD);

    const user = await prisma.user.create({
      data: {
        email,
        emailVerified: true,
        name: `Stock ${opts.prefix}`,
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
      .set("X-Forwarded-For", `10.95.0.${createdUserIds.length + 1}`)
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
    await prisma.$connect();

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

    // Seed 1 active perfume (2 enabled sizes + 1 disabled tester) and 1 inactive perfume
    const activeProd = await prisma.product.create({
      data: {
        slug: `zeus-${runId}`,
        name: `ZEUS ${runId}`,
        inspiredBy: "Reference",
        gender: "MEN",
        concentration: "EDP",
        isActive: true,
        variants: {
          create: [
            {
              sku: `LE-ZEUS-${runId}-15ML`,
              sizeType: "BOTTLE_15ML",
              sizeLabel: "15 ml",
              priceBdt: 399,
              lowStockThreshold: 5,
              isActive: true,
            },
            {
              sku: `LE-ZEUS-${runId}-30ML`,
              sizeType: "BOTTLE_30ML",
              sizeLabel: "30 ml",
              priceBdt: 749,
              lowStockThreshold: 5,
              isActive: true,
            },
            {
              sku: `LE-ZEUS-${runId}-1_5ML`,
              sizeType: "TESTER_1_5ML",
              sizeLabel: "1.5 ml Tester",
              priceBdt: 69,
              lowStockThreshold: 5,
              isActive: false,
            },
          ],
        },
      },
      include: { variants: true },
    });
    createdProductIds.push(activeProd.id);
    activeProductId = activeProd.id;
    variant15Id =
      activeProd.variants.find((v) => v.sizeType === "BOTTLE_15ML")?.id ?? "";
    variant30Id =
      activeProd.variants.find((v) => v.sizeType === "BOTTLE_30ML")?.id ?? "";
    disabledTesterId =
      activeProd.variants.find((v) => v.sizeType === "TESTER_1_5ML")?.id ?? "";

    const inactiveProd = await prisma.product.create({
      data: {
        slug: `inactive-${runId}`,
        name: `Inactive ${runId}`,
        inspiredBy: "Ref",
        gender: "WOMEN",
        concentration: "EDP",
        isActive: false,
        variants: {
          create: [
            {
              sku: `LE-INACT-${runId}-15ML`,
              sizeType: "BOTTLE_15ML",
              sizeLabel: "15 ml",
              priceBdt: 399,
              lowStockThreshold: 5,
              isActive: true,
            },
          ],
        },
      },
    });
    createdProductIds.push(inactiveProd.id);
    inactiveProductId = inactiveProd.id;
  });

  afterAll(async () => {
    if (createdProductIds.length > 0) {
      const variants = await prisma.productVariant.findMany({
        where: { productId: { in: createdProductIds } },
        select: { id: true },
      });
      const variantIds = variants.map((v) => v.id);
      const batches = await prisma.batch.findMany({
        where: { variantId: { in: variantIds } },
        select: { id: true },
      });
      const batchIds = batches.map((b) => b.id);

      await prisma.auditLog.deleteMany({
        where: {
          OR: [
            { entityId: { in: createdProductIds } },
            { entityId: { in: variantIds } },
            { entityId: { in: batchIds } },
          ],
        },
      });
      await prisma.stockMovement.deleteMany({
        where: { variantId: { in: variantIds } },
      });
      await prisma.batch.deleteMany({
        where: { variantId: { in: variantIds } },
      });
      await prisma.productVariant.deleteMany({
        where: { productId: { in: createdProductIds } },
      });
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

  it("refuses guests, members, owners without 2FA, and missing CSRF origin", async () => {
    expect((await request(app).get("/api/admin/stock/summary")).status).toBe(
      401,
    );
    expect(
      (
        await request(app)
          .get("/api/admin/stock/overview")
          .set("Cookie", memberCookie)
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .get("/api/admin/stock/movements")
          .set("Cookie", no2faCookie)
      ).status,
    ).toBe(403);

    const noOriginFill = await request(app)
      .post("/api/admin/stock/batches")
      .set("Cookie", ownerCookie)
      .send({
        variantId: variant15Id,
        batchNumber: `NOORIG-${runId}`,
        quantity: 5,
        filledAt: "2026-12-28",
        idempotencyKey: `key-noorig-${runId}`,
      });
    expect(noOriginFill.status).toBe(403);
  });

  it("suggests Dhaka-dated batch numbers, fills batches atomically, and enforces idempotency + conflict rejection", async () => {
    const suggest1 = await request(app)
      .get(
        `/api/admin/stock/batches/suggest?variantId=${variant15Id}&date=2026-12-28`,
      )
      .set("Cookie", ownerCookie);
    expect(suggest1.status).toBe(200);
    expect(suggest1.body.batchNumber).toBe(
      `ZEUS-${runId.toUpperCase()}-15-20261228-01`,
    );

    const batchNumber = suggest1.body.batchNumber as string;
    const fillKey = `fill-key-1-${runId}`;
    const payload = {
      variantId: variant15Id,
      batchNumber,
      quantity: 20,
      filledAt: "2026-12-28",
      notes: "First production fill",
      idempotencyKey: fillKey,
    };

    // Simulate simultaneous double-click with identical payload & key
    const [r1, r2] = await Promise.all([
      request(app)
        .post("/api/admin/stock/batches")
        .set("Origin", TEST_ORIGIN)
        .set("Cookie", ownerCookie)
        .send(payload),
      request(app)
        .post("/api/admin/stock/batches")
        .set("Origin", TEST_ORIGIN)
        .set("Cookie", ownerCookie)
        .send(payload),
    ]);

    const statuses = [r1.status, r2.status].sort();
    expect(statuses).toEqual([200, 201]);

    // Stock MUST have been added exactly once (20, not 40)
    const afterVariant = await prisma.productVariant.findUniqueOrThrow({
      where: { id: variant15Id },
    });
    expect(afterVariant.stockOnHand).toBe(20);

    const batchRows = await prisma.batch.findMany({
      where: { variantId: variant15Id },
    });
    expect(batchRows).toHaveLength(1);
    expect(batchRows[0]?.remainingQty).toBe(20);

    // Reusing the SAME idempotency key with DIFFERENT data must be rejected (409)
    const conflictRes = await request(app)
      .post("/api/admin/stock/batches")
      .set("Origin", TEST_ORIGIN)
      .set("Cookie", ownerCookie)
      .send({
        ...payload,
        quantity: 99,
      });
    expect(conflictRes.status).toBe(409);
    expect(conflictRes.body.code).toBe("IDEMPOTENCY_KEY_CONFLICT");

    // Duplicate batchNumber with a NEW idempotency key must be rejected (409)
    const dupBatchRes = await request(app)
      .post("/api/admin/stock/batches")
      .set("Origin", TEST_ORIGIN)
      .set("Cookie", ownerCookie)
      .send({
        ...payload,
        idempotencyKey: `fill-key-dup-${runId}`,
      });
    expect(dupBatchRes.status).toBe(409);
    expect(dupBatchRes.body.code).toBe("DUPLICATE_BATCH_NUMBER");

    // Next suggestion increments to -02
    const suggest2 = await request(app)
      .get(
        `/api/admin/stock/batches/suggest?variantId=${variant15Id}&date=2026-12-28`,
      )
      .set("Cookie", ownerCookie);
    expect(suggest2.status).toBe(200);
    expect(suggest2.body.batchNumber).toBe(
      `ZEUS-${runId.toUpperCase()}-15-20261228-02`,
    );

    // Audit log written
    const logs = await prisma.auditLog.findMany({
      where: {
        entityType: "BATCH",
        entityId: batchRows[0]?.id ?? "",
        action: "BATCH_FILL",
      },
    });
    expect(logs).toHaveLength(1);
    expect(logs[0]?.actorUserId).toBe(ownerUserId);
  });

  it("supports +/- adjustments and - damaged write-offs, requires reason, enforces reserved/non-negative bounds, and enforces idempotency", async () => {
    const batch = await prisma.batch.findFirstOrThrow({
      where: { variantId: variant15Id },
    });

    // Missing reason rejected
    const noReason = await request(app)
      .post("/api/admin/stock/adjustments")
      .set("Origin", TEST_ORIGIN)
      .set("Cookie", ownerCookie)
      .send({
        batchId: batch.id,
        type: "ADJUSTMENT",
        quantityDelta: -1,
        reason: "  ",
        idempotencyKey: `adj-noreason-${runId}`,
      });
    expect(noReason.status).toBe(400);

    // Positive DAMAGED_WRITEOFF rejected
    const posWriteoff = await request(app)
      .post("/api/admin/stock/adjustments")
      .set("Origin", TEST_ORIGIN)
      .set("Cookie", ownerCookie)
      .send({
        batchId: batch.id,
        type: "DAMAGED_WRITEOFF",
        quantityDelta: 2,
        reason: "Broken sprayer",
        idempotencyKey: `adj-poswo-${runId}`,
      });
    expect(posWriteoff.status).toBe(400);

    // Positive adjustment (+3) with double-click replay & conflict check
    const posKey = `adj-pos-${runId}`;
    const posPayload = {
      batchId: batch.id,
      type: "ADJUSTMENT",
      quantityDelta: 3,
      reason: "Physical recount found 3 extra bottles",
      idempotencyKey: posKey,
    };
    const pos1 = await request(app)
      .post("/api/admin/stock/adjustments")
      .set("Origin", TEST_ORIGIN)
      .set("Cookie", ownerCookie)
      .send(posPayload);
    expect(pos1.status).toBe(201);
    expect(pos1.body.variant.stockOnHand).toBe(23);
    expect(pos1.body.batch.remainingQty).toBe(23);

    // Replay same key + same payload => 200, stock stays 23
    const posReplay = await request(app)
      .post("/api/admin/stock/adjustments")
      .set("Origin", TEST_ORIGIN)
      .set("Cookie", ownerCookie)
      .send(posPayload);
    expect(posReplay.status).toBe(200);
    expect(posReplay.body.replayed).toBe(true);
    expect(posReplay.body.variant.stockOnHand).toBe(23);

    // Reuse same key + DIFFERENT payload => 409 conflict
    const posConflict = await request(app)
      .post("/api/admin/stock/adjustments")
      .set("Origin", TEST_ORIGIN)
      .set("Cookie", ownerCookie)
      .send({ ...posPayload, quantityDelta: 5 });
    expect(posConflict.status).toBe(409);
    expect(posConflict.body.code).toBe("IDEMPOTENCY_KEY_CONFLICT");

    // Negative damaged write-off (-2) => 21
    const woRes = await request(app)
      .post("/api/admin/stock/adjustments")
      .set("Origin", TEST_ORIGIN)
      .set("Cookie", ownerCookie)
      .send({
        batchId: batch.id,
        type: "DAMAGED_WRITEOFF",
        quantityDelta: -2,
        reason: "2 bottles leaked during packing",
        idempotencyKey: `adj-wo-${runId}`,
      });
    expect(woRes.status).toBe(201);
    expect(woRes.body.variant.stockOnHand).toBe(21);
    expect(woRes.body.batch.remainingQty).toBe(21);

    // Cannot reduce batch below 0
    const belowZero = await request(app)
      .post("/api/admin/stock/adjustments")
      .set("Origin", TEST_ORIGIN)
      .set("Cookie", ownerCookie)
      .send({
        batchId: batch.id,
        type: "ADJUSTMENT",
        quantityDelta: -25,
        reason: "Invalid over-reduction",
        idempotencyKey: `adj-neg-${runId}`,
      });
    expect(belowZero.status).toBe(400);
    expect(belowZero.body.code).toBe("INSUFFICIENT_BATCH_STOCK");

    // Simulate 18 reserved bottles -> available is 3 -> reducing by -4 must be refused!
    await prisma.productVariant.update({
      where: { id: variant15Id },
      data: { stockReserved: 18 },
    });
    try {
      const belowReserved = await request(app)
        .post("/api/admin/stock/adjustments")
        .set("Origin", TEST_ORIGIN)
        .set("Cookie", ownerCookie)
        .send({
          batchId: batch.id,
          type: "ADJUSTMENT",
          quantityDelta: -4,
          reason: "Attempt below reserved",
          idempotencyKey: `adj-res-${runId}`,
        });
      expect(belowReserved.status).toBe(400);
      expect(belowReserved.body.code).toBe("BELOW_RESERVED_STOCK");

      // Reducing by -3 (to exactly 18 on hand = 18 reserved) succeeds
      const exactReserved = await request(app)
        .post("/api/admin/stock/adjustments")
        .set("Origin", TEST_ORIGIN)
        .set("Cookie", ownerCookie)
        .send({
          batchId: batch.id,
          type: "ADJUSTMENT",
          quantityDelta: -3,
          reason: "Exact match to reserved count",
          idempotencyKey: `adj-res-ok-${runId}`,
        });
      expect(exactReserved.status).toBe(201);
      expect(exactReserved.body.variant).toMatchObject({
        stockOnHand: 18,
        stockReserved: 18,
        availableStock: 0,
      });
      expect(exactReserved.body.batch.remainingQty).toBe(18);
    } finally {
      await prisma.productVariant.update({
        where: { id: variant15Id },
        data: { stockReserved: 0 },
      });
    }
  });

  it("tracks low-stock limits (available <= threshold on active products and enabled sizes only) and paginates movements", async () => {
    // At this point:
    // - variant15Id (active): onHand=18, reserved=0, available=18, threshold=5 => NOT low stock
    // - variant30Id (active): onHand=0, reserved=0, available=0, threshold=5 => LOW stock
    // - disabledTesterId (disabled): excluded from low-stock count
    // - inactiveProductId variant (product inactive): excluded from low-stock count
    expect(activeProductId).toBeTruthy();
    expect(disabledTesterId).toBeTruthy();
    expect(inactiveProductId).toBeTruthy();

    const overviewBefore = await request(app)
      .get(`/api/admin/stock/overview?q=${encodeURIComponent(runId)}`)
      .set("Cookie", ownerCookie);
    expect(overviewBefore.status).toBe(200);
    // Only active products + enabled sizes shown by default (variant15Id + variant30Id)
    expect(overviewBefore.body.items).toHaveLength(2);
    const row15Before = overviewBefore.body.items.find(
      (i: { variantId: string }) => i.variantId === variant15Id,
    );
    const row30Before = overviewBefore.body.items.find(
      (i: { variantId: string }) => i.variantId === variant30Id,
    );
    expect(row15Before.isLowStock).toBe(false);
    expect(row30Before.isLowStock).toBe(true);

    // Raise threshold on variant15Id to 18 => available (18) <= threshold (18) => becomes low stock!
    const threshRes = await request(app)
      .patch(`/api/admin/stock/variants/${variant15Id}/threshold`)
      .set("Origin", TEST_ORIGIN)
      .set("Cookie", ownerCookie)
      .send({ lowStockThreshold: 18 });
    expect(threshRes.status).toBe(200);
    expect(threshRes.body.variant.lowStockThreshold).toBe(18);

    const lowOnly = await request(app)
      .get(
        `/api/admin/stock/overview?q=${encodeURIComponent(runId)}&lowStockOnly=true`,
      )
      .set("Cookie", ownerCookie);
    expect(lowOnly.status).toBe(200);
    expect(lowOnly.body.items).toHaveLength(2);

    // Verify threshold audit log
    const threshLogs = await prisma.auditLog.findMany({
      where: {
        entityType: "VARIANT",
        entityId: variant15Id,
        action: "LOW_STOCK_THRESHOLD_UPDATE",
      },
    });
    expect(threshLogs).toHaveLength(1);

    // Paginated movement history (4 movements created on variant15Id: 1 fill + 3 adjustments/writeoffs)
    const movPage1 = await request(app)
      .get(`/api/admin/stock/movements?variantId=${variant15Id}&page=1&pageSize=2`)
      .set("Cookie", ownerCookie);
    expect(movPage1.status).toBe(200);
    expect(movPage1.body.total).toBe(4);
    expect(movPage1.body.totalPages).toBe(2);
    expect(movPage1.body.items).toHaveLength(2);

    const movWriteOff = await request(app)
      .get(
        `/api/admin/stock/movements?variantId=${variant15Id}&type=DAMAGED_WRITEOFF`,
      )
      .set("Cookie", ownerCookie);
    expect(movWriteOff.status).toBe(200);
    expect(movWriteOff.body.total).toBe(1);
    expect(movWriteOff.body.items[0].quantityDelta).toBe(-2);
  });
});
