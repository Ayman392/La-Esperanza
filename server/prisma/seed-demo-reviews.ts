import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client.js";

interface DemoReviewSeed {
  quote: string;
  authorName: string;
  authorMeta: string;
  rating: number;
  perfumeHint: string;
  sortOrder: number;
}

const DEMO_REVIEWS: readonly DemoReviewSeed[] = [
  {
    quote:
      "ZEUS opens crisp and peppery and settles into a clean woody trail that lasts through my whole office day in Dhaka.",
    authorName: "Tanvir Ahmed",
    authorMeta: "Dhaka · ZEUS (15 ml)",
    rating: 5,
    perfumeHint: "ZEUS",
    sortOrder: 1,
  },
  {
    quote:
      "Ordered POSEIDON as a gift for my brother. Fresh aquatic scent without feeling sharp, and the 15 ml bottle travels easily.",
    authorName: "Nusrat Jahan",
    authorMeta: "Dhaka · POSEIDON (15 ml)",
    rating: 5,
    perfumeHint: "POSEIDON",
    sortOrder: 2,
  },
  {
    quote:
      "VENYX has a warm evening sweetness that stays on my scarf until the next morning. Great value for an everyday bottle.",
    authorName: "Maliha Rahman",
    authorMeta: "Chattogram · VENYX (30 ml)",
    rating: 5,
    perfumeHint: "VENYX",
    sortOrder: 3,
  },
  {
    quote:
      "LUME feels light and floral without being overpowering in humid weather. I started with the tester and came back for 30 ml.",
    authorName: "Tasnim Akter",
    authorMeta: "Dhaka · LUME (30 ml)",
    rating: 5,
    perfumeHint: "LUME",
    sortOrder: 4,
  },
  {
    quote:
      "MYST is smooth, slightly smoky, and works well for dinners and evening plans. Two sprays are enough.",
    authorName: "Farhan Kabir",
    authorMeta: "Sylhet · MYST (15 ml)",
    rating: 4,
    perfumeHint: "MYST",
    sortOrder: 5,
  },
  {
    quote:
      "VELOUR has a soft, cozy dry-down that gets compliments whenever I wear it to university.",
    authorName: "Lamia Chowdhury",
    authorMeta: "Dhaka · VELOUR (15 ml)",
    rating: 5,
    perfumeHint: "VELOUR",
    sortOrder: 6,
  },
  {
    quote:
      "Tried ZEUS and POSEIDON testers first before picking a full bottle. Ordering on WhatsApp was quick and delivery arrived well packed.",
    authorName: "Sajid Hossain",
    authorMeta: "Dhaka · Tester Set",
    rating: 5,
    perfumeHint: "ZEUS",
    sortOrder: 7,
  },
  {
    quote:
      "VENYX and LUME are my go-to rotation now—LUME for daytime classes and VENYX for family dinners.",
    authorName: "Faria Tabassum",
    authorMeta: "Rajshahi · VENYX & LUME",
    rating: 5,
    perfumeHint: "LUME",
    sortOrder: 8,
  },
  {
    quote:
      "Clean atomizer, tidy packaging, and MYST holds up surprisingly well even after a long commute.",
    authorName: "Mehedi Hasan",
    authorMeta: "Dhaka · MYST (30 ml)",
    rating: 4,
    perfumeHint: "MYST",
    sortOrder: 9,
  },
];

async function main() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("DATABASE_URL is required to seed demo reviews.");
  }

  const adapter = new PrismaPg({ connectionString });
  const prisma = new PrismaClient({ adapter });

  try {
    const existingDemoCount = await prisma.review.count({
      where: { isDemo: true },
    });

    if (existingDemoCount > 0) {
      console.log(
        `Skipping demo review seed: ${existingDemoCount} demo review(s) already exist. Delete them in /admin/reviews first to re-seed.`,
      );
      return;
    }

    const products = await prisma.product.findMany({
      select: { id: true, name: true },
    });
    const productByName = new Map<string, string>(
      products.map((p) => [p.name.trim().toUpperCase(), p.id]),
    );

    await prisma.review.createMany({
      data: DEMO_REVIEWS.map((item) => ({
        quote: item.quote,
        authorName: item.authorName,
        authorMeta: item.authorMeta,
        rating: item.rating,
        productId: productByName.get(item.perfumeHint.toUpperCase()) ?? null,
        imageUrl: null,
        isPublished: true,
        isDemo: true,
        sortOrder: item.sortOrder,
      })),
    });

    console.log(
      `Seeded ${DEMO_REVIEWS.length} demo reviews (isDemo = true). Delete them from /admin/reviews before launch.`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error("Failed to seed demo reviews:", err);
  process.exit(1);
});
