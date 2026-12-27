import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client.js";

const connectionString = process.env.DIRECT_URL ?? process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error("DIRECT_URL or DATABASE_URL is required to run db seed");
}

const adapter = new PrismaPg({ connectionString });
const prisma = new PrismaClient({ adapter });

async function main(): Promise<void> {
  await prisma.storeSettings.upsert({
    where: { id: 1 },
    update: {},
    create: {
      id: 1,
      deliveryInsideDhakaBdt: 60,
      deliveryOutsideDhakaBdt: 120,
      requireAdvanceOutsideDhaka: true,
      bundle3x15mlPriceBdt: 1099,
      bundle3x30mlPriceBdt: 1999,
      minStandaloneTesters: 3,
      freeTesterOn3x15mlEnabled: true,
      freeTesterEvery15mlCount: 3,
      freeTesterAppliesToBundle: true,
    },
  });

  console.log("Seeded default StoreSettings (id=1).");
}

try {
  await main();
} finally {
  await prisma.$disconnect();
}
