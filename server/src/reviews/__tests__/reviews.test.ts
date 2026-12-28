import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { configureTestDatabaseEnv } from "../../auth/__tests__/test-env.js";

// Bind Prisma strictly to TEST_DATABASE_URL before importing app / prisma
configureTestDatabaseEnv();

const { hashPassword } = await import("better-auth/crypto");
const { createApp } = await import("../../app.js");
const { env } = await import("../../config/env.js");
const { disconnectPrisma, prisma } = await import("../../db/prisma.js");

const TEST_ORIGIN = process.env.CLIENT_ORIGIN ?? "http://localhost:3000";
const TEST_PASSWORD = "Strong-Reviews-Test-Pass-2026!";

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

describe("Reviews API (/api/reviews & /api/admin/reviews)", () => {
  const runId = randomUUID().slice(0, 8);
  const cloudName = resolveCloudNameForTestUrl();
  const createdUserIds: string[] = [];
  const createdReviewIds: string[] = [];
  const createdProductIds: string[] = [];

  const app = createApp({ trustProxyHops: 1 });

  let ownerCookie = "";
  let memberCookie = "";
  let no2faOwnerCookie = "";
  let testProductId = "";

  async function seedUserAndLogin(opts: {
    prefix: string;
    role: "OWNER" | "MEMBER";
    enable2faAfterLogin?: boolean;
  }) {
    const email = `rev-${opts.prefix}-${runId}@la-esperanza.test`;
    const passwordHash = await hashPassword(TEST_PASSWORD);

    const user = await prisma.user.create({
      data: {
        email,
        emailVerified: true,
        name: `Rev ${opts.prefix}`,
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

    return { user, cookie };
  }

  beforeAll(async () => {
    const owner = await seedUserAndLogin({
      prefix: "owner",
      role: "OWNER",
      enable2faAfterLogin: true,
    });
    ownerCookie = owner.cookie;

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

    const product = await prisma.product.create({
      data: {
        slug: `rev-perfume-${runId}`,
        name: `ZEUS ${runId}`,
        inspiredBy: "Test Reference",
        gender: "MEN",
        concentration: "EDP",
        topNotes: [],
        heartNotes: [],
        baseNotes: [],
        seasons: [],
        occasions: [],
        imageUrls: [],
        isActive: true,
      },
    });
    testProductId = product.id;
    createdProductIds.push(product.id);
  });

  afterAll(async () => {
    if (createdReviewIds.length > 0) {
      await prisma.auditLog.deleteMany({
        where: {
          entityType: "REVIEW",
          entityId: { in: [...createdReviewIds, "demo-batch"] },
        },
      });
      await prisma.review.deleteMany({
        where: { id: { in: createdReviewIds } },
      });
    }
    if (createdProductIds.length > 0) {
      await prisma.product.deleteMany({
        where: { id: { in: createdProductIds } },
      });
    }
    if (createdUserIds.length > 0) {
      await prisma.auditLog.deleteMany({
        where: { actorUserId: { in: createdUserIds } },
      });
      await prisma.user.deleteMany({
        where: { id: { in: createdUserIds } },
      });
    }
    await disconnectPrisma();
  });

  it("refuses guests, members, owners without 2FA, and missing CSRF origin on /api/admin/reviews", async () => {
    const guest = await request(app).get("/api/admin/reviews");
    expect(guest.status).toBe(401);

    const member = await request(app)
      .get("/api/admin/reviews")
      .set("Cookie", memberCookie);
    expect(member.status).toBe(403);

    const no2fa = await request(app)
      .get("/api/admin/reviews")
      .set("Cookie", no2faOwnerCookie);
    expect(no2fa.status).toBe(403);

    const noOrigin = await request(app)
      .post("/api/admin/reviews")
      .set("Cookie", ownerCookie)
      .send({
        quote: "Clean fragrance that lasts all day.",
        authorName: "Test Buyer",
      });
    expect(noOrigin.status).toBe(403);
  });

  it("rejects setting isDemo on POST/PATCH and rejects untrusted or traversal imageUrl values", async () => {
    const withIsDemo = await request(app)
      .post("/api/admin/reviews")
      .set("Cookie", ownerCookie)
      .set("Origin", TEST_ORIGIN)
      .send({
        quote: "Trying to inject isDemo flag.",
        authorName: "Test Buyer",
        isDemo: true,
      });
    expect(withIsDemo.status).toBe(400);

    for (const badUrl of [
      "https://unavatar.io/github/test",
      "https://images.unsplash.com/photo-123",
      "https://res.cloudinary.com/other-cloud/image/upload/v1/x.webp",
      "/images/../secret.png",
      "/images//double.png",
      "javascript:alert(1)",
    ]) {
      const badRes = await request(app)
        .post("/api/admin/reviews")
        .set("Cookie", ownerCookie)
        .set("Origin", TEST_ORIGIN)
        .send({
          quote: "Valid quote text for testing image validation.",
          authorName: "Test Buyer",
          imageUrl: badUrl,
        });
      expect(badRes.status).toBe(400);
    }
  });

  it("creates, updates, toggles published, serves display-only fields on public GET /api/reviews, and writes audit logs", async () => {
    const createRes = await request(app)
      .post("/api/admin/reviews")
      .set("Cookie", ownerCookie)
      .set("Origin", TEST_ORIGIN)
      .send({
        quote: `Warm woody trail that holds through Dhaka traffic (${runId}).`,
        authorName: "Tanvir Test",
        authorMeta: "Dhaka · 15 ml",
        rating: 5,
        productId: testProductId,
        imageUrl: `https://res.cloudinary.com/${cloudName}/image/upload/v1/la-esperanza/reviews/avatar.webp`,
        isPublished: true,
        sortOrder: 1,
      });

    expect(createRes.status).toBe(201);
    const createdId = createRes.body.review.id as string;
    createdReviewIds.push(createdId);
    expect(createRes.body.review.isDemo).toBe(false);

    // Reject PATCH attempting to flip isDemo
    const patchDemoRes = await request(app)
      .patch(`/api/admin/reviews/${createdId}`)
      .set("Cookie", ownerCookie)
      .set("Origin", TEST_ORIGIN)
      .send({ isDemo: true });
    expect(patchDemoRes.status).toBe(400);

    // Public GET returns published review with display fields ONLY
    const publicRes = await request(app)
      .get("/api/reviews")
      .set("X-Forwarded-For", "10.97.0.50");
    expect(publicRes.status).toBe(200);
    expect(publicRes.headers["cache-control"]).toContain("public");
    expect(publicRes.headers["cache-control"]).toContain("max-age=60");

    const foundPublic = (
      publicRes.body.items as Array<Record<string, unknown>>
    ).find((item) => item.id === createdId);
    expect(foundPublic).toBeDefined();
    expect(Object.keys(foundPublic ?? {}).sort()).toEqual([
      "authorMeta",
      "authorName",
      "id",
      "imageUrl",
      "productName",
      "quote",
      "rating",
    ]);
    expect(foundPublic?.productName).toBe(`ZEUS ${runId}`);

    // Hide review -> must disappear from public GET /api/reviews
    const hideRes = await request(app)
      .patch(`/api/admin/reviews/${createdId}`)
      .set("Cookie", ownerCookie)
      .set("Origin", TEST_ORIGIN)
      .send({ isPublished: false });
    expect(hideRes.status).toBe(200);
    expect(hideRes.body.review.isPublished).toBe(false);

    const publicAfterHide = await request(app)
      .get("/api/reviews")
      .set("X-Forwarded-For", "10.97.0.50");
    const stillVisible = (
      publicAfterHide.body.items as Array<{ id: string }>
    ).some((item) => item.id === createdId);
    expect(stillVisible).toBe(false);

    // Verify audit logs written
    const audits = await prisma.auditLog.findMany({
      where: { entityType: "REVIEW", entityId: createdId },
      orderBy: { createdAt: "asc" },
    });
    expect(audits.map((a) => a.action)).toEqual(["CREATE", "UNPUBLISH"]);
  });

  it("deletes all isDemo reviews via DELETE /api/admin/reviews/demo without deleting real reviews, and deletes one by id", async () => {
    const demoReview = await prisma.review.create({
      data: {
        quote: `Demo preview review (${runId}).`,
        authorName: "Demo User",
        authorMeta: "Dhaka · ZEUS",
        rating: 5,
        isPublished: true,
        isDemo: true,
        sortOrder: 0,
      },
    });
    createdReviewIds.push(demoReview.id);

    const realReview = await prisma.review.create({
      data: {
        quote: `Real customer review (${runId}).`,
        authorName: "Real Buyer",
        authorMeta: "Dhaka · LUME",
        rating: 5,
        isPublished: true,
        isDemo: false,
        sortOrder: 2,
      },
    });
    createdReviewIds.push(realReview.id);

    const bulkRes = await request(app)
      .delete("/api/admin/reviews/demo")
      .set("Cookie", ownerCookie)
      .set("Origin", TEST_ORIGIN);
    expect(bulkRes.status).toBe(200);
    expect(bulkRes.body.deletedCount).toBeGreaterThanOrEqual(1);

    const demoStillThere = await prisma.review.findUnique({
      where: { id: demoReview.id },
    });
    expect(demoStillThere).toBeNull();

    const realStillThere = await prisma.review.findUnique({
      where: { id: realReview.id },
    });
    expect(realStillThere).not.toBeNull();

    // Single delete
    const deleteOneRes = await request(app)
      .delete(`/api/admin/reviews/${realReview.id}`)
      .set("Cookie", ownerCookie)
      .set("Origin", TEST_ORIGIN);
    expect(deleteOneRes.status).toBe(200);
    expect(deleteOneRes.body.deleted.id).toBe(realReview.id);
  });

  it("enforces PostgreSQL CHECK constraints rejecting blank quote/authorName and out-of-range ratings (0 or 6)", async () => {
    await expect(
      prisma.review.create({
        data: {
          quote: "   ",
          authorName: "Valid Name",
        },
      }),
    ).rejects.toThrow(/Review_text_not_blank_check|check constraint/i);

    await expect(
      prisma.review.create({
        data: {
          quote: "Valid quote text.",
          authorName: "   ",
        },
      }),
    ).rejects.toThrow(/Review_text_not_blank_check|check constraint/i);

    await expect(
      prisma.review.create({
        data: {
          quote: "Valid quote text.",
          authorName: "Valid Name",
          rating: 0,
        },
      }),
    ).rejects.toThrow(/Review_rating_check|check constraint/i);

    await expect(
      prisma.review.create({
        data: {
          quote: "Valid quote text.",
          authorName: "Valid Name",
          rating: 6,
        },
      }),
    ).rejects.toThrow(/Review_rating_check|check constraint/i);
  });

  it("enforces rate limiting on public GET /api/reviews", async () => {
    const limitedApp = createApp({
      trustProxyHops: 1,
      publicReviewsRateLimitMax: 2,
    });

    for (let i = 0; i < 2; i += 1) {
      const res = await request(limitedApp)
        .get("/api/reviews")
        .set("X-Forwarded-For", "10.97.0.99");
      expect(res.status).toBe(200);
    }

    const blocked = await request(limitedApp)
      .get("/api/reviews")
      .set("X-Forwarded-For", "10.97.0.99");
    expect(blocked.status).toBe(429);
    expect(blocked.body.code).toBe("RATE_LIMIT_EXCEEDED");
  });
});
