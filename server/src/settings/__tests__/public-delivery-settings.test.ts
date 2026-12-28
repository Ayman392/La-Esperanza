import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { configureTestDatabaseEnv } from "../../auth/__tests__/test-env.js";

// Bind Prisma strictly to TEST_DATABASE_URL before importing app / prisma
configureTestDatabaseEnv();

const { createApp } = await import("../../app.js");
const { disconnectPrisma, prisma } = await import("../../db/prisma.js");

describe("Public Delivery Settings API (/api/settings/delivery)", () => {
  const app = createApp({ trustProxyHops: 1 });

  let originalSettings: {
    deliveryInsideDhakaBdt: number;
    deliveryOutsideDhakaBdt: number;
    requireAdvanceOutsideDhaka: boolean;
  } | null = null;
  let createdRow = false;

  beforeAll(async () => {
    const existing = await prisma.storeSettings.findUnique({
      where: { id: 1 },
      select: {
        deliveryInsideDhakaBdt: true,
        deliveryOutsideDhakaBdt: true,
        requireAdvanceOutsideDhaka: true,
      },
    });

    if (existing) {
      originalSettings = existing;
    } else {
      createdRow = true;
      await prisma.storeSettings.create({
        data: {
          id: 1,
          deliveryInsideDhakaBdt: 60,
          deliveryOutsideDhakaBdt: 120,
          requireAdvanceOutsideDhaka: true,
        },
      });
    }
  });

  afterAll(async () => {
    if (originalSettings) {
      await prisma.storeSettings.update({
        where: { id: 1 },
        data: originalSettings,
      });
    } else if (createdRow) {
      await prisma.storeSettings.deleteMany({ where: { id: 1 } });
    }
    await disconnectPrisma();
  });

  it("returns ONLY the three delivery fields from StoreSettings and exposes no other settings", async () => {
    await prisma.storeSettings.update({
      where: { id: 1 },
      data: {
        deliveryInsideDhakaBdt: 75,
        deliveryOutsideDhakaBdt: 140,
        requireAdvanceOutsideDhaka: false,
      },
    });

    const res = await request(app)
      .get("/api/settings/delivery")
      .set("X-Forwarded-For", "10.96.0.1");

    expect(res.status).toBe(200);
    expect(res.headers["cache-control"]).toContain("public");
    expect(res.headers["cache-control"]).toContain("max-age=60");

    // Top-level keys must strictly be ["delivery"]
    expect(Object.keys(res.body as Record<string, unknown>)).toEqual([
      "delivery",
    ]);

    const delivery = (res.body as { delivery: Record<string, unknown> })
      .delivery;
    expect(Object.keys(delivery).sort()).toEqual([
      "insideDhakaBdt",
      "outsideDhakaBdt",
      "requireAdvanceOutsideDhaka",
    ]);
    expect(delivery).toEqual({
      insideDhakaBdt: 75,
      outsideDhakaBdt: 140,
      requireAdvanceOutsideDhaka: false,
    });

    const serialized = JSON.stringify(res.body);
    expect(serialized).not.toContain("bundle3x15mlPriceBdt");
    expect(serialized).not.toContain("bundle3x30mlPriceBdt");
    expect(serialized).not.toContain("minStandaloneTesters");
    expect(serialized).not.toContain("freeTester");
    expect(serialized).not.toContain("updatedById");
    expect(serialized).not.toContain("updatedAt");
  });

  it("enforces rate limiting on public delivery settings requests", async () => {
    const limitedApp = createApp({
      trustProxyHops: 1,
      publicDeliveryRateLimitMax: 2,
    });

    for (let i = 0; i < 2; i += 1) {
      const res = await request(limitedApp)
        .get("/api/settings/delivery")
        .set("X-Forwarded-For", "10.96.0.99");
      expect(res.status).toBe(200);
    }

    const blocked = await request(limitedApp)
      .get("/api/settings/delivery")
      .set("X-Forwarded-For", "10.96.0.99");
    expect(blocked.status).toBe(429);
    expect(blocked.body.code).toBe("RATE_LIMIT_EXCEEDED");
  });
});
