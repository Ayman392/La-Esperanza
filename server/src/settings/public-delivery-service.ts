import { prisma } from "../db/prisma.js";

export interface PublicDeliverySettingsDto {
  insideDhakaBdt: number;
  outsideDhakaBdt: number;
  requireAdvanceOutsideDhaka: boolean;
}

export const DEFAULT_PUBLIC_DELIVERY_SETTINGS: PublicDeliverySettingsDto = {
  insideDhakaBdt: 60,
  outsideDhakaBdt: 120,
  requireAdvanceOutsideDhaka: true,
};

/**
 * Explicitly selects ONLY the three public delivery fields from StoreSettings
 * so bundle pricing, tester thresholds, and audit metadata are never read or exposed.
 */
export async function getPublicDeliverySettings(): Promise<PublicDeliverySettingsDto> {
  const row = await prisma.storeSettings.findUnique({
    where: { id: 1 },
    select: {
      deliveryInsideDhakaBdt: true,
      deliveryOutsideDhakaBdt: true,
      requireAdvanceOutsideDhaka: true,
    },
  });

  if (!row) {
    return { ...DEFAULT_PUBLIC_DELIVERY_SETTINGS };
  }

  return {
    insideDhakaBdt: row.deliveryInsideDhakaBdt,
    outsideDhakaBdt: row.deliveryOutsideDhakaBdt,
    requireAdvanceOutsideDhaka: row.requireAdvanceOutsideDhaka,
  };
}
