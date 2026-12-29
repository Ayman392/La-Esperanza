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
const TEST_PASSWORD = "Strong-Settings-Test-Pass-2026!";

function toCookieHeader(res: request.Response): string {
  const header = res.headers["set-cookie"];
  if (!header) return "";
  const list = Array.isArray(header) ? header : [header];
  return list
    .map((cookie) => cookie.split(";")[0] ?? "")
    .filter(Boolean)
    .join("; ");
}

describe("StoreSettings API (/api/admin/settings & /api/settings/checkout)", () => {
  const runId = randomUUID().slice(0, 8);
  const createdUserIds: string[] = [];
  const revalidateSpy = vi.fn<() => void>();

  const app = createApp({
    trustProxyHops: 1,
    revalidatePublicProducts: revalidateSpy,
  });

  let ownerCookie = "";
  let ownerUserId = "";
  let memberCookie = "";
  let no2faCookie = "";

  let originalSettings: {
    deliveryInsideDhakaBdt: number;
    deliveryOutsideDhakaBdt: number;
    requireAdvanceOutsideDhaka: boolean;
    bkashNumber: string | null;
    bkashAccountType: "PERSONAL" | "MERCHANT" | "AGENT";
    nagadNumber: string | null;
    nagadAccountType: "PERSONAL" | "MERCHANT" | "AGENT";
    bundle3x15mlPriceBdt: number;
    bundle3x30mlPriceBdt: number;
    minStandaloneTesters: number;
    freeTesterOn3x15mlEnabled: boolean;
    freeTesterEvery15mlCount: number;
    freeTesterAppliesToBundle: boolean;
    updatedById: string | null;
  } | null = null;

  async function seedUserAndLogin(opts: {
    prefix: string;
    role: "OWNER" | "MEMBER";
    enable2faAfterLogin?: boolean;
  }) {
    const email = `settings-${opts.prefix}-${runId}@la-esperanza.test`;
    const passwordHash = await hashPassword(TEST_PASSWORD);

    const user = await prisma.user.create({
      data: {
        email,
        emailVerified: true,
        name: `Settings ${opts.prefix}`,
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
    const existing = await prisma.storeSettings.findUnique({ where: { id: 1 } });
    if (existing) {
      originalSettings = {
        deliveryInsideDhakaBdt: existing.deliveryInsideDhakaBdt,
        deliveryOutsideDhakaBdt: existing.deliveryOutsideDhakaBdt,
        requireAdvanceOutsideDhaka: existing.requireAdvanceOutsideDhaka,
        bkashNumber: existing.bkashNumber,
        bkashAccountType: existing.bkashAccountType,
        nagadNumber: existing.nagadNumber,
        nagadAccountType: existing.nagadAccountType,
        bundle3x15mlPriceBdt: existing.bundle3x15mlPriceBdt,
        bundle3x30mlPriceBdt: existing.bundle3x30mlPriceBdt,
        minStandaloneTesters: existing.minStandaloneTesters,
        freeTesterOn3x15mlEnabled: existing.freeTesterOn3x15mlEnabled,
        freeTesterEvery15mlCount: existing.freeTesterEvery15mlCount,
        freeTesterAppliesToBundle: existing.freeTesterAppliesToBundle,
        updatedById: existing.updatedById,
      };
    }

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
  });

  afterAll(async () => {
    if (originalSettings) {
      await prisma.storeSettings.upsert({
        where: { id: 1 },
        create: { id: 1, ...originalSettings },
        update: originalSettings,
      });
    } else {
      await prisma.storeSettings.deleteMany({ where: { id: 1 } });
    }
    await prisma.auditLog.deleteMany({
      where: {
        entityType: "STORE_SETTINGS",
        actorUserId: { in: createdUserIds },
      },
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

  it("refuses guests, members, owners without 2FA, and untrusted CSRF origins on /api/admin/settings", async () => {
    const guestRes = await request(app).get("/api/admin/settings");
    expect(guestRes.status).toBe(401);
    expect(guestRes.headers["cache-control"]).toBe("no-store");

    const memberRes = await request(app)
      .get("/api/admin/settings")
      .set("Cookie", memberCookie);
    expect(memberRes.status).toBe(403);

    const no2faRes = await request(app)
      .get("/api/admin/settings")
      .set("Cookie", no2faCookie);
    expect(no2faRes.status).toBe(403);

    const badOriginPatch = await request(app)
      .patch("/api/admin/settings")
      .set("Cookie", ownerCookie)
      .set("Origin", "https://evil.example.com")
      .send({ deliveryInsideDhakaBdt: 70 });
    expect(badOriginPatch.status).toBe(403);
  });

  it("validates fields strictly, normalizes +880/dashed wallet numbers, clears to null without noisy no-op AuditLogs, and upserts cleanly", async () => {
    // Reject empty {} and unknown fields
    const emptyRes = await request(app)
      .patch("/api/admin/settings")
      .set("Cookie", ownerCookie)
      .set("Origin", TEST_ORIGIN)
      .send({});
    expect(emptyRes.status).toBe(400);

    const unknownRes = await request(app)
      .patch("/api/admin/settings")
      .set("Cookie", ownerCookie)
      .set("Origin", TEST_ORIGIN)
      .send({ deliveryInsideDhakaBdt: 60, secretFlag: true });
    expect(unknownRes.status).toBe(400);

    // Reject invalid phone and negative fee
    const badPhoneRes = await request(app)
      .patch("/api/admin/settings")
      .set("Cookie", ownerCookie)
      .set("Origin", TEST_ORIGIN)
      .send({ bkashNumber: "01212345678" });
    expect(badPhoneRes.status).toBe(400);

    const negativeFeeRes = await request(app)
      .patch("/api/admin/settings")
      .set("Cookie", ownerCookie)
      .set("Origin", TEST_ORIGIN)
      .send({ deliveryInsideDhakaBdt: -10 });
    expect(negativeFeeRes.status).toBe(400);

    // Delete row id=1 briefly to prove PATCH upserts cleanly on a fresh table
    await prisma.storeSettings.deleteMany({ where: { id: 1 } });
    revalidateSpy.mockClear();

    const upsertRes = await request(app)
      .patch("/api/admin/settings")
      .set("Cookie", ownerCookie)
      .set("Origin", TEST_ORIGIN)
      .send({
        deliveryInsideDhakaBdt: 65,
        deliveryOutsideDhakaBdt: 130,
        requireAdvanceOutsideDhaka: true,
        bkashNumber: "+880 1878-855571",
        bkashAccountType: "MERCHANT",
        nagadNumber: "01712-345678",
        nagadAccountType: "PERSONAL",
      });

    expect(upsertRes.status).toBe(200);
    expect(upsertRes.body.settings.deliveryInsideDhakaBdt).toBe(65);
    expect(upsertRes.body.settings.deliveryOutsideDhakaBdt).toBe(130);
    expect(upsertRes.body.settings.bkashNumber).toBe("01878855571");
    expect(upsertRes.body.settings.bkashAccountType).toBe("MERCHANT");
    expect(upsertRes.body.settings.nagadNumber).toBe("01712345678");
    expect(upsertRes.body.settings.nagadAccountType).toBe("PERSONAL");
    expect(revalidateSpy).toHaveBeenCalledTimes(1);

    // AuditLog diff contains ONLY actually changed fields (nagadAccountType was already PERSONAL)
    const logsAfterFirst = await prisma.auditLog.findMany({
      where: {
        entityType: "STORE_SETTINGS",
        actorUserId: ownerUserId,
      },
      orderBy: { createdAt: "desc" },
    });
    expect(logsAfterFirst).toHaveLength(1);
    const firstAfter = logsAfterFirst[0]?.afterData as Record<string, unknown>;
    expect(firstAfter.bkashNumber).toBe("01878855571");
    expect(firstAfter.bkashAccountType).toBe("MERCHANT");
    expect(firstAfter.nagadAccountType).toBeUndefined();
    expect(firstAfter.requireAdvanceOutsideDhaka).toBeUndefined();

    // Clear nagadNumber via "" -> becomes null and logs diff
    revalidateSpy.mockClear();
    const clearRes = await request(app)
      .patch("/api/admin/settings")
      .set("Cookie", ownerCookie)
      .set("Origin", TEST_ORIGIN)
      .send({ nagadNumber: "" });

    expect(clearRes.status).toBe(200);
    expect(clearRes.body.settings.nagadNumber).toBeNull();
    expect(revalidateSpy).toHaveBeenCalledTimes(1);

    // Second clear via "" on already-null nagadNumber must be a clean no-op (no AuditLog, no revalidation)
    revalidateSpy.mockClear();
    const noopClearRes = await request(app)
      .patch("/api/admin/settings")
      .set("Cookie", ownerCookie)
      .set("Origin", TEST_ORIGIN)
      .send({ nagadNumber: "" });

    expect(noopClearRes.status).toBe(200);
    expect(revalidateSpy).not.toHaveBeenCalled();

    const logsAfterNoop = await prisma.auditLog.findMany({
      where: {
        entityType: "STORE_SETTINGS",
        actorUserId: ownerUserId,
      },
    });
    expect(logsAfterNoop).toHaveLength(2);
  });

  it("enforces StoreSettings_wallet_numbers_check at the PostgreSQL database level", async () => {
    await expect(
      prisma.$executeRaw`
        UPDATE "StoreSettings"
        SET "bkashNumber" = '01212345678'
        WHERE "id" = 1
      `,
    ).rejects.toThrow(/StoreSettings_wallet_numbers_check/);

    await expect(
      prisma.$executeRaw`
        UPDATE "StoreSettings"
        SET "nagadNumber" = ''
        WHERE "id" = 1
      `,
    ).rejects.toThrow(/StoreSettings_wallet_numbers_check/);
  });

  it("serves strictly scoped public checkout settings (no-store, null unset wallets) and enforces rate limiting", async () => {
    const res = await request(app)
      .get("/api/settings/checkout")
      .set("X-Forwarded-For", "10.95.0.50");

    expect(res.status).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(Object.keys(res.body as Record<string, unknown>)).toEqual([
      "checkout",
    ]);

    const { checkout } = res.body as {
      checkout: Record<string, unknown>;
    };
    expect(Object.keys(checkout).sort()).toEqual([
      "delivery",
      "promos",
      "wallets",
    ]);
    expect(checkout).toEqual({
      delivery: {
        insideDhakaBdt: 65,
        outsideDhakaBdt: 130,
        requireAdvanceOutsideDhaka: true,
      },
      wallets: {
        bkash: {
          number: "01878855571",
          accountType: "Merchant",
        },
        nagad: null,
      },
      promos: {
        bundle3x15mlPriceBdt: 1099,
        bundle3x30mlPriceBdt: 1999,
        minStandaloneTesters: 3,
        freeTesterOn3x15mlEnabled: true,
        freeTesterEvery15mlCount: 3,
        freeTesterAppliesToBundle: true,
      },
    });

    const serialized = JSON.stringify(res.body);
    expect(serialized).not.toContain("updatedById");
    expect(serialized).not.toContain("updatedAt");
    expect(serialized).not.toContain("costBdt");
    expect(serialized).not.toContain('"id"');

    // Rate limiting check
    const limitedApp = createApp({
      trustProxyHops: 1,
      publicCheckoutSettingsRateLimitMax: 2,
    });
    for (let i = 0; i < 2; i += 1) {
      const ok = await request(limitedApp)
        .get("/api/settings/checkout")
        .set("X-Forwarded-For", "10.95.0.99");
      expect(ok.status).toBe(200);
    }
    const blocked = await request(limitedApp)
      .get("/api/settings/checkout")
      .set("X-Forwarded-For", "10.95.0.99");
    expect(blocked.status).toBe(429);
    expect(blocked.body.code).toBe("RATE_LIMIT_EXCEEDED");
  });
});
