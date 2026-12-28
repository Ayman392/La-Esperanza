import { randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { configureTestDatabaseEnv } from "../../auth/__tests__/test-env.js";

// Bind Prisma strictly to TEST_DATABASE_URL before importing app / prisma
configureTestDatabaseEnv();

const { createApp } = await import("../../app.js");
const { disconnectPrisma, prisma } = await import("../../db/prisma.js");

describe("Public Products API (/api/products)", () => {
  const runId = randomUUID().slice(0, 8);
  const createdProductIds: string[] = [];

  const app = createApp({ trustProxyHops: 1 });

  let activeMenSlug = "";
  let activeWomenSlug = "";
  let inactiveSlug = "";

  beforeAll(async () => {
    activeMenSlug = `pub-men-${runId}`;
    activeWomenSlug = `pub-women-${runId}`;
    inactiveSlug = `pub-inactive-${runId}`;

    const menProduct = await prisma.product.create({
      data: {
        slug: activeMenSlug,
        name: `Velvet Cedar ${runId}`,
        inspiredBy: `Dior Sauvage ${runId}`,
        gender: "MEN",
        concentration: "EDP",
        description: "Woody aromatic inspired perfume.",
        topNotes: ["Bergamot", "Pepper"],
        heartNotes: ["Lavender"],
        baseNotes: ["Cedar", "Ambroxan"],
        longevity: "8 hours",
        projection: "Moderate",
        seasons: ["All year"],
        occasions: ["Daily", "Office"],
        imageUrls: [
          "https://res.cloudinary.com/demo/image/upload/v1/bottle-1.webp",
          "https://res.cloudinary.com/demo/image/upload/v1/bottle-2.webp",
        ],
        isActive: true,
        sortOrder: 1,
        variants: {
          create: [
            {
              sku: `LE-PUB-M15-${runId}`,
              sizeType: "BOTTLE_15ML",
              sizeLabel: "15 ml",
              priceBdt: 399,
              costBdt: 145,
              stockOnHand: 10,
              stockReserved: 2,
              lowStockThreshold: 5,
              isActive: true,
            },
            {
              sku: `LE-PUB-M30-${runId}`,
              sizeType: "BOTTLE_30ML",
              sizeLabel: "30 ml",
              priceBdt: 749,
              costBdt: 260,
              stockOnHand: 3,
              stockReserved: 3, // all reserved -> out of stock
              lowStockThreshold: 5,
              isActive: true,
            },
            {
              sku: `LE-PUB-MT-${runId}`,
              sizeType: "TESTER_1_5ML",
              sizeLabel: "1.5 ml Tester",
              priceBdt: 69,
              costBdt: 25,
              stockOnHand: 15,
              stockReserved: 0,
              lowStockThreshold: 5,
              isActive: false, // disabled size -> must not appear
            },
          ],
        },
      },
    });
    createdProductIds.push(menProduct.id);

    const womenProduct = await prisma.product.create({
      data: {
        slug: activeWomenSlug,
        name: `Rose Amber ${runId}`,
        inspiredBy: `YSL Libre ${runId}`,
        gender: "WOMEN",
        concentration: "EDP",
        description: null,
        topNotes: ["Mandarin"],
        heartNotes: ["Orange Blossom"],
        baseNotes: ["Vanilla"],
        seasons: ["Spring"],
        occasions: ["Date"],
        imageUrls: [],
        isActive: true,
        sortOrder: 2,
        variants: {
          create: [
            {
              sku: `LE-PUB-W15-${runId}`,
              sizeType: "BOTTLE_15ML",
              sizeLabel: "15 ml",
              priceBdt: 399,
              costBdt: 140,
              stockOnHand: 0,
              stockReserved: 0,
              lowStockThreshold: 5,
              isActive: true,
            },
            {
              sku: `LE-PUB-W30-${runId}`,
              sizeType: "BOTTLE_30ML",
              sizeLabel: "30 ml",
              priceBdt: 749,
              costBdt: 250,
              stockOnHand: 0,
              stockReserved: 0,
              lowStockThreshold: 5,
              isActive: true,
            },
            {
              sku: `LE-PUB-WT-${runId}`,
              sizeType: "TESTER_1_5ML",
              sizeLabel: "1.5 ml Tester",
              priceBdt: 69,
              costBdt: 20,
              stockOnHand: 5,
              stockReserved: 0,
              lowStockThreshold: 5,
              isActive: true,
            },
          ],
        },
      },
    });
    createdProductIds.push(womenProduct.id);

    const inactiveProduct = await prisma.product.create({
      data: {
        slug: inactiveSlug,
        name: `Hidden Oud ${runId}`,
        inspiredBy: `Secret Reference ${runId}`,
        gender: "UNISEX",
        concentration: "EDP",
        topNotes: [],
        heartNotes: [],
        baseNotes: [],
        seasons: [],
        occasions: [],
        imageUrls: [],
        isActive: false,
        sortOrder: 0,
        variants: {
          create: [
            {
              sku: `LE-PUB-I15-${runId}`,
              sizeType: "BOTTLE_15ML",
              sizeLabel: "15 ml",
              priceBdt: 399,
              costBdt: 130,
              stockOnHand: 20,
              stockReserved: 0,
              lowStockThreshold: 5,
              isActive: true,
            },
          ],
        },
      },
    });
    createdProductIds.push(inactiveProduct.id);
  });

  afterAll(async () => {
    if (createdProductIds.length > 0) {
      await prisma.productVariant.deleteMany({
        where: { productId: { in: createdProductIds } },
      });
      await prisma.product.deleteMany({
        where: { id: { in: createdProductIds } },
      });
    }
    await disconnectPrisma();
  });

  it("lists only active products and active variants, computes real availability, and never leaks internal cost or stock counts", async () => {
    const res = await request(app)
      .get(`/api/products?q=${encodeURIComponent(runId)}`)
      .set("X-Forwarded-For", "10.95.0.1");

    expect(res.status).toBe(200);
    expect(res.headers["cache-control"]).toContain("public");
    expect(res.headers["cache-control"]).toContain("max-age=60");

    const body = res.body as {
      items: Array<Record<string, unknown> & { slug: string; variants: Array<Record<string, unknown>> }>;
      total: number;
    };

    expect(body.total).toBe(2);
    expect(body.items.map((p) => p.slug)).toEqual([
      activeMenSlug,
      activeWomenSlug,
    ]);

    const men = body.items[0];
    expect(men).toBeDefined();
    expect(men?.inStock).toBe(true);
    expect(men?.variants).toHaveLength(2); // disabled tester omitted

    const v15 = men?.variants.find((v) => v.sizeType === "BOTTLE_15ML");
    const v30 = men?.variants.find((v) => v.sizeType === "BOTTLE_30ML");
    expect(v15?.inStock).toBe(true); // 10 - 2 > 0
    expect(v30?.inStock).toBe(false); // 3 - 3 === 0

    // Ensure sensitive/internal fields are completely absent
    const serialized = JSON.stringify(body);
    expect(serialized).not.toContain("costBdt");
    expect(serialized).not.toContain("stockOnHand");
    expect(serialized).not.toContain("stockReserved");
    expect(serialized).not.toContain("lowStockThreshold");
    expect(serialized).not.toContain(inactiveSlug);
  });

  it("supports case-insensitive gender filtering and search by inspiredBy", async () => {
    const womenRes = await request(app)
      .get(`/api/products?gender=women&q=${encodeURIComponent(runId)}`)
      .set("X-Forwarded-For", "10.95.0.2");

    expect(womenRes.status).toBe(200);
    expect(womenRes.body.items).toHaveLength(1);
    expect(womenRes.body.items[0].slug).toBe(activeWomenSlug);

    const inspiredRes = await request(app)
      .get(`/api/products?q=${encodeURIComponent(`YSL Libre ${runId}`)}`)
      .set("X-Forwarded-For", "10.95.0.2");

    expect(inspiredRes.status).toBe(200);
    expect(inspiredRes.body.items).toHaveLength(1);
    expect(inspiredRes.body.items[0].slug).toBe(activeWomenSlug);
  });

  it("returns active product by slug without leaking cost and 404 for inactive or missing slugs", async () => {
    const okRes = await request(app)
      .get(`/api/products/${activeMenSlug}`)
      .set("X-Forwarded-For", "10.95.0.3");

    expect(okRes.status).toBe(200);
    expect(okRes.body.product.slug).toBe(activeMenSlug);
    expect(JSON.stringify(okRes.body)).not.toContain("costBdt");
    expect(JSON.stringify(okRes.body)).not.toContain("stockOnHand");

    const inactiveRes = await request(app)
      .get(`/api/products/${inactiveSlug}`)
      .set("X-Forwarded-For", "10.95.0.3");
    expect(inactiveRes.status).toBe(404);

    const missingRes = await request(app)
      .get(`/api/products/does-not-exist-${runId}`)
      .set("X-Forwarded-For", "10.95.0.3");
    expect(missingRes.status).toBe(404);
  });

  it("enforces rate limiting on public product requests", async () => {
    const limitedApp = createApp({
      trustProxyHops: 1,
      publicProductsRateLimitMax: 3,
    });

    for (let i = 0; i < 3; i += 1) {
      const res = await request(limitedApp)
        .get(`/api/products?q=${encodeURIComponent(runId)}`)
        .set("X-Forwarded-For", "10.95.0.99");
      expect(res.status).toBe(200);
    }

    const blocked = await request(limitedApp)
      .get(`/api/products?q=${encodeURIComponent(runId)}`)
      .set("X-Forwarded-For", "10.95.0.99");
    expect(blocked.status).toBe(429);
    expect(blocked.body.code).toBe("RATE_LIMIT_EXCEEDED");
  });
});
