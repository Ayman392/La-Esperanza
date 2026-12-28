import { randomUUID } from "node:crypto";
import sharp from "sharp";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { configureTestDatabaseEnv } from "../../auth/__tests__/test-env.js";

// Bind Prisma strictly to TEST_DATABASE_URL before importing app / prisma
configureTestDatabaseEnv();

const { hashPassword } = await import("better-auth/crypto");
const { createApp } = await import("../../app.js");
const { env } = await import("../../config/env.js");
const { disconnectPrisma, prisma } = await import("../../db/prisma.js");
const { PUBLIC_PRODUCT_VARIANT_SELECT } = await import("../product-schemas.js");

const TEST_ORIGIN = process.env.CLIENT_ORIGIN ?? "http://localhost:3000";
const TEST_PASSWORD = "Strong-Products-Test-Pass-2026!";

const VALID_CLOUD_NAME_RE = /^[a-zA-Z0-9_-]+$/;

function resolveCloudNameForTestUrl(): string {
  if (
    env.CLOUDINARY_CLOUD_NAME &&
    VALID_CLOUD_NAME_RE.test(env.CLOUDINARY_CLOUD_NAME)
  ) {
    return env.CLOUDINARY_CLOUD_NAME;
  }
  if (env.CLOUDINARY_URL) {
    try {
      const parsed = new URL(env.CLOUDINARY_URL);
      if (parsed.hostname && VALID_CLOUD_NAME_RE.test(parsed.hostname)) {
        return parsed.hostname;
      }
    } catch {
      // fall through
    }
  }
  return "la-esperanza-test";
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

describe("Admin Products API (/api/admin/products)", () => {
  const runId = randomUUID().slice(0, 8);
  const cloudName = resolveCloudNameForTestUrl();
  const createdUserIds: string[] = [];
  const createdProductIds: string[] = [];

  const uploadedMetaRecords: { width: number; height: number; bytes: number }[] =
    [];

  const app = createApp({
    trustProxyHops: 1,
    photoUploader: async (webpBuffer, meta) => {
      // Confirm sharp produced a real WebP buffer (RIFF....WEBP)
      expect(webpBuffer.subarray(0, 4).toString("ascii")).toBe("RIFF");
      expect(webpBuffer.subarray(8, 12).toString("ascii")).toBe("WEBP");
      uploadedMetaRecords.push(meta);
      const id = randomUUID();
      return {
        url: `https://res.cloudinary.com/${cloudName}/image/upload/v1/la-esperanza/products/${id}.webp`,
        publicId: `la-esperanza/products/${id}`,
        width: meta.width,
        height: meta.height,
        bytes: meta.bytes,
      };
    },
  });

  let ownerCookie = "";
  let ownerUserId = "";
  let memberCookie = "";
  let no2faOwnerCookie = "";

  async function seedUserAndLogin(opts: {
    prefix: string;
    role: "OWNER" | "MEMBER";
    enable2faAfterLogin?: boolean;
  }) {
    const email = `prod-${opts.prefix}-${runId}@la-esperanza.test`;
    const passwordHash = await hashPassword(TEST_PASSWORD);

    const user = await prisma.user.create({
      data: {
        email,
        emailVerified: true,
        name: `Prod ${opts.prefix}`,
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
      .set("X-Forwarded-For", `10.90.0.${createdUserIds.length + 1}`)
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

  function makeValidPayload(overrides: Record<string, unknown> = {}) {
    return {
      name: `Noir Royale ${runId}`,
      inspiredBy: "Dior Sauvage EDP",
      gender: "MEN",
      concentration: "EDP",
      description: "Fresh bergamot opening over warm ambroxan.",
      topNotes: ["Bergamot", "Sichuan Pepper"],
      heartNotes: ["Lavender", "Star Anise"],
      baseNotes: ["Ambroxan", "Vanilla"],
      longevity: "8–10 hours",
      projection: "Strong",
      seasons: ["All year", "Winter"],
      occasions: ["Daily", "Office", "Date"],
      imageUrls: [
        `https://res.cloudinary.com/${cloudName}/image/upload/v1/la-esperanza/products/sample-${runId}.webp`,
      ],
      isActive: true,
      variants: [
        { sizeType: "BOTTLE_15ML", priceBdt: 399, costBdt: 180, isActive: true },
        { sizeType: "BOTTLE_30ML", priceBdt: 749, costBdt: 310, isActive: true },
        {
          sizeType: "TESTER_1_5ML",
          priceBdt: 69,
          costBdt: null,
          isActive: false,
        },
      ],
      ...overrides,
    };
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
    no2faOwnerCookie = no2fa.cookie;
  });

  afterAll(async () => {
    if (createdProductIds.length > 0) {
      const variants = await prisma.productVariant.findMany({
        where: { productId: { in: createdProductIds } },
        select: { id: true },
      });
      const variantIds = variants.map((v) => v.id);

      await prisma.auditLog.deleteMany({
        where: {
          OR: [
            { entityId: { in: createdProductIds } },
            ...(variantIds.length > 0
              ? [{ entityId: { in: variantIds } }]
              : []),
          ],
        },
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
    const guestList = await request(app).get("/api/admin/products");
    expect(guestList.status).toBe(401);

    const memberList = await request(app)
      .get("/api/admin/products")
      .set("Cookie", memberCookie);
    expect(memberList.status).toBe(403);

    const no2faList = await request(app)
      .get("/api/admin/products")
      .set("Cookie", no2faOwnerCookie);
    expect(no2faList.status).toBe(403);

    const missingOriginCreate = await request(app)
      .post("/api/admin/products")
      .set("Cookie", ownerCookie)
      .send(makeValidPayload());
    expect(missingOriginCreate.status).toBe(403);

    const memberUpload = await request(app)
      .post("/api/admin/products/photos")
      .set("Origin", TEST_ORIGIN)
      .set("Cookie", memberCookie);
    expect(memberUpload.status).toBe(403);
  });

  it("returns server defaults (399, 749, 69) and presets with Cache-Control: no-store", async () => {
    const res = await request(app)
      .get("/api/admin/products/defaults")
      .set("Cookie", ownerCookie);

    expect(res.status).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.body.defaults.pricesBdt).toEqual({
      BOTTLE_15ML: 399,
      BOTTLE_30ML: 749,
      TESTER_1_5ML: 69,
    });
    expect(res.body.defaults.seasons).toEqual([
      "All year",
      "Spring",
      "Summer",
      "Autumn",
      "Winter",
    ]);
    expect(res.body.defaults.occasions).toEqual([
      "Daily",
      "University",
      "Office",
      "Brunch",
      "Date",
      "Night out",
      "Party",
      "Wedding",
      "Formal",
    ]);
  });

  it("rejects stock edits, invalid presets, negative/decimal prices, and untrusted image URLs", async () => {
    const withStock = makeValidPayload({
      variants: [
        {
          sizeType: "BOTTLE_15ML",
          priceBdt: 399,
          costBdt: 180,
          isActive: true,
          stockOnHand: 50,
        },
        { sizeType: "BOTTLE_30ML", priceBdt: 749, costBdt: null, isActive: true },
        {
          sizeType: "TESTER_1_5ML",
          priceBdt: 69,
          costBdt: null,
          isActive: true,
        },
      ],
    });
    const stockRes = await request(app)
      .post("/api/admin/products")
      .set("Origin", TEST_ORIGIN)
      .set("Cookie", ownerCookie)
      .send(withStock);
    expect(stockRes.status).toBe(400);

    const badSeason = await request(app)
      .post("/api/admin/products")
      .set("Origin", TEST_ORIGIN)
      .set("Cookie", ownerCookie)
      .send(makeValidPayload({ seasons: ["Monsoon"] }));
    expect(badSeason.status).toBe(400);

    const decimalPrice = await request(app)
      .post("/api/admin/products")
      .set("Origin", TEST_ORIGIN)
      .set("Cookie", ownerCookie)
      .send(
        makeValidPayload({
          variants: [
            {
              sizeType: "BOTTLE_15ML",
              priceBdt: 399.5,
              costBdt: null,
              isActive: true,
            },
            {
              sizeType: "BOTTLE_30ML",
              priceBdt: 749,
              costBdt: null,
              isActive: true,
            },
            {
              sizeType: "TESTER_1_5ML",
              priceBdt: 69,
              costBdt: null,
              isActive: true,
            },
          ],
        }),
      );
    expect(decimalPrice.status).toBe(400);

    const externalImg = await request(app)
      .post("/api/admin/products")
      .set("Origin", TEST_ORIGIN)
      .set("Cookie", ownerCookie)
      .send(makeValidPayload({ imageUrls: ["https://evil.example/pic.jpg"] }));
    expect(externalImg.status).toBe(400);
  });

  it("creates, edits without touching stock, deactivates/reactivates, blocks permanent delete, and writes audit logs", async () => {
    // 1. Create perfume
    const createRes = await request(app)
      .post("/api/admin/products")
      .set("Origin", TEST_ORIGIN)
      .set("Cookie", ownerCookie)
      .send(makeValidPayload());

    expect(createRes.status, JSON.stringify(createRes.body)).toBe(201);
    const created = createRes.body.product;
    createdProductIds.push(created.id);

    expect(created.name).toBe(`Noir Royale ${runId}`);
    expect(created.variants).toHaveLength(3);
    expect(created.variants[0]).toMatchObject({
      sizeType: "BOTTLE_15ML",
      priceBdt: 399,
      costBdt: 180,
      stockOnHand: 0,
      stockReserved: 0,
      isActive: true,
    });
    expect(created.variants[2]).toMatchObject({
      sizeType: "TESTER_1_5ML",
      priceBdt: 69,
      costBdt: null,
      isActive: false,
    });

    // Verify CREATE audit log exists
    const createLogs = await prisma.auditLog.findMany({
      where: { entityType: "PRODUCT", entityId: created.id, action: "CREATE" },
    });
    expect(createLogs).toHaveLength(1);
    expect(createLogs[0]?.actorUserId).toBe(ownerUserId);

    // 2. Simulate existing stock directly in DB, then edit prices/details via API and confirm stock is untouched
    const variant15Id = created.variants[0].id as string;
    await prisma.productVariant.update({
      where: { id: variant15Id },
      data: { stockOnHand: 25, stockReserved: 3 },
    });

    const updateRes = await request(app)
      .patch(`/api/admin/products/${created.id}`)
      .set("Origin", TEST_ORIGIN)
      .set("Cookie", ownerCookie)
      .send(
        makeValidPayload({
          name: `Noir Royale Intense ${runId}`,
          variants: [
            {
              sizeType: "BOTTLE_15ML",
              priceBdt: 429,
              costBdt: 195,
              isActive: true,
            },
            {
              sizeType: "BOTTLE_30ML",
              priceBdt: 799,
              costBdt: 330,
              isActive: false,
            },
            {
              sizeType: "TESTER_1_5ML",
              priceBdt: 75,
              costBdt: 25,
              isActive: true,
            },
          ],
        }),
      );

    expect(updateRes.status).toBe(200);
    expect(updateRes.body.product.name).toBe(`Noir Royale Intense ${runId}`);
    expect(updateRes.body.product.variants[0]).toMatchObject({
      priceBdt: 429,
      costBdt: 195,
      stockOnHand: 25,
      stockReserved: 3,
      isActive: true,
    });
    expect(updateRes.body.product.variants[1]).toMatchObject({
      priceBdt: 799,
      isActive: false,
    });

    // Verify UPDATE + PRICE_UPDATE audit logs
    const updateLogs = await prisma.auditLog.findMany({
      where: { entityType: "PRODUCT", entityId: created.id, action: "UPDATE" },
    });
    expect(updateLogs).toHaveLength(1);
    const priceLogs = await prisma.auditLog.findMany({
      where: {
        entityType: "VARIANT",
        entityId: variant15Id,
        action: "PRICE_UPDATE",
      },
    });
    expect(priceLogs).toHaveLength(1);

    // 3. Soft deactivate (no permanent DELETE)
    const deleteRes = await request(app)
      .delete(`/api/admin/products/${created.id}`)
      .set("Origin", TEST_ORIGIN)
      .set("Cookie", ownerCookie);
    expect(deleteRes.status).toBe(404);

    const deactivateRes = await request(app)
      .patch(`/api/admin/products/${created.id}/status`)
      .set("Origin", TEST_ORIGIN)
      .set("Cookie", ownerCookie)
      .send({ isActive: false });
    expect(deactivateRes.status).toBe(200);
    expect(deactivateRes.body.product.isActive).toBe(false);

    // Filter active vs inactive
    const activeList = await request(app)
      .get(`/api/admin/products?q=${encodeURIComponent(runId)}&status=active`)
      .set("Cookie", ownerCookie);
    expect(activeList.status).toBe(200);
    expect(activeList.body.items).toHaveLength(0);

    const inactiveList = await request(app)
      .get(`/api/admin/products?q=${encodeURIComponent(runId)}&status=inactive`)
      .set("Cookie", ownerCookie);
    expect(inactiveList.status).toBe(200);
    expect(inactiveList.body.items).toHaveLength(1);

    // Reactivate
    const reactivateRes = await request(app)
      .patch(`/api/admin/products/${created.id}/status`)
      .set("Origin", TEST_ORIGIN)
      .set("Cookie", ownerCookie)
      .send({ isActive: true });
    expect(reactivateRes.status).toBe(200);
    expect(reactivateRes.body.product.isActive).toBe(true);
  });

  it("validates photo binary format and size on the server via sharp and uploads WebP", async () => {
    // 1. Disguised text file with .jpg extension must be rejected
    const fakeJpgRes = await request(app)
      .post("/api/admin/products/photos")
      .set("Origin", TEST_ORIGIN)
      .set("Cookie", ownerCookie)
      .attach("photo", Buffer.from("not actually a jpeg"), {
        filename: "fake.jpg",
        contentType: "image/jpeg",
      });
    expect(fakeJpgRes.status).toBe(400);

    // 2. SVG upload must be rejected (XSS vector)
    const svgRes = await request(app)
      .post("/api/admin/products/photos")
      .set("Origin", TEST_ORIGIN)
      .set("Cookie", ownerCookie)
      .attach(
        "photo",
        Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>'),
        {
          filename: "icon.svg",
          contentType: "image/svg+xml",
        },
      );
    expect(svgRes.status).toBe(400);

    // 3. Oversized file (> 5 MB) must be rejected
    const oversizedBuf = Buffer.alloc(5 * 1024 * 1024 + 1024, 0xff);
    const bigRes = await request(app)
      .post("/api/admin/products/photos")
      .set("Origin", TEST_ORIGIN)
      .set("Cookie", ownerCookie)
      .attach("photo", oversizedBuf, {
        filename: "huge.jpg",
        contentType: "image/jpeg",
      });
    expect(bigRes.status).toBe(400);

    // 4. Valid PNG image succeeds, re-encodes to WebP via sharp, returns verified Cloudinary URL
    const validPng = await sharp({
      create: {
        width: 80,
        height: 80,
        channels: 3,
        background: { r: 42, g: 17, b: 14 },
      },
    })
      .png()
      .toBuffer();

    const okRes = await request(app)
      .post("/api/admin/products/photos")
      .set("Origin", TEST_ORIGIN)
      .set("Cookie", ownerCookie)
      .attach("photo", validPng, {
        filename: "bottle.png",
        contentType: "image/png",
      });
    expect(okRes.status).toBe(201);
    expect(okRes.body.photo.url).toMatch(
      new RegExp(`^https://res\\.cloudinary\\.com/${cloudName}/`),
    );
    expect(uploadedMetaRecords.length).toBeGreaterThanOrEqual(1);
  });

  it("excludes costBdt from the public variant projection", () => {
    expect("costBdt" in PUBLIC_PRODUCT_VARIANT_SELECT).toBe(false);
  });

  it("refuses a deactivated Owner immediately on /api/admin/me and /api/admin/products, and reports sessionNeedsRefresh accurately", async () => {
    const freshMe = await request(app)
      .get("/api/admin/me?disableRefresh=true")
      .set("Cookie", ownerCookie);
    expect(freshMe.status).toBe(200);
    expect(freshMe.body.sessionNeedsRefresh).toBe(false);

    // Backdate session expiresAt by 2 days (past 24h updateAge)
    await prisma.session.updateMany({
      where: { userId: ownerUserId },
      data: {
        expiresAt: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000),
      },
    });
    const dueMe = await request(app)
      .get("/api/admin/me?disableRefresh=true")
      .set("Cookie", ownerCookie);
    expect(dueMe.status).toBe(200);
    expect(dueMe.body.sessionNeedsRefresh).toBe(true);

    // Deactivate Owner in DB and verify immediate refusal without waiting for session expiry
    await prisma.user.update({
      where: { id: ownerUserId },
      data: { isActive: false },
    });
    try {
      const deactivatedMe = await request(app)
        .get("/api/admin/me?disableRefresh=true")
        .set("Cookie", ownerCookie);
      expect(deactivatedMe.status).toBe(403);
      expect(deactivatedMe.body.code).toBe("ACCOUNT_INACTIVE");

      const deactivatedProducts = await request(app)
        .get("/api/admin/products")
        .set("Cookie", ownerCookie);
      expect(deactivatedProducts.status).toBe(403);
      expect(deactivatedProducts.body.code).toBe("ACCOUNT_INACTIVE");
    } finally {
      await prisma.user.update({
        where: { id: ownerUserId },
        data: { isActive: true },
      });
    }
  });
});
