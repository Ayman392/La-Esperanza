import type {
  Prisma,
  WalletAccountType,
} from "../generated/prisma/client.js";
import { prisma } from "../db/prisma.js";
import type { PublicProductsRevalidator } from "../lib/revalidate-client.js";
import type { AdminUpdateStoreSettingsInput } from "./settings-schemas.js";

export type PublicWalletAccountTypeLabel = "Personal" | "Merchant" | "Agent";

export interface PublicCheckoutWalletDto {
  number: string;
  accountType: PublicWalletAccountTypeLabel;
}

export interface PublicCheckoutPromosDto {
  bundle3x15mlPriceBdt: number;
  bundle3x30mlPriceBdt: number;
  minStandaloneTesters: number;
  freeTesterOn3x15mlEnabled: boolean;
  freeTesterEvery15mlCount: number;
  freeTesterAppliesToBundle: boolean;
}

export interface PublicCheckoutSettingsDto {
  delivery: {
    insideDhakaBdt: number;
    outsideDhakaBdt: number;
    requireAdvanceOutsideDhaka: boolean;
  };
  wallets: {
    bkash: PublicCheckoutWalletDto | null;
    nagad: PublicCheckoutWalletDto | null;
  };
  promos: PublicCheckoutPromosDto;
}

export interface AdminStoreSettingsDto {
  deliveryInsideDhakaBdt: number;
  deliveryOutsideDhakaBdt: number;
  requireAdvanceOutsideDhaka: boolean;
  bkashNumber: string | null;
  bkashAccountType: WalletAccountType;
  nagadNumber: string | null;
  nagadAccountType: WalletAccountType;
  bundle3x15mlPriceBdt: number;
  bundle3x30mlPriceBdt: number;
  minStandaloneTesters: number;
  freeTesterOn3x15mlEnabled: boolean;
  freeTesterEvery15mlCount: number;
  freeTesterAppliesToBundle: boolean;
  updatedBy: { id: string; name: string } | null;
  updatedAt: string | null;
}

export interface AdminStoreSettingsAuditLogDto {
  id: string;
  action: string;
  actorName: string | null;
  beforeData: unknown;
  afterData: unknown;
  createdAt: string;
}

export interface AdminStoreSettingsResponseDto {
  settings: AdminStoreSettingsDto;
  auditLogs: AdminStoreSettingsAuditLogDto[];
}

export interface SettingsServiceOptions {
  revalidatePublicProducts?: PublicProductsRevalidator | undefined;
}

function mapWalletAccountTypeLabel(
  accountType: WalletAccountType,
): PublicWalletAccountTypeLabel {
  switch (accountType) {
    case "MERCHANT":
      return "Merchant";
    case "AGENT":
      return "Agent";
    case "PERSONAL":
      return "Personal";
  }
}

export const DEFAULT_ADMIN_STORE_SETTINGS: AdminStoreSettingsDto = {
  deliveryInsideDhakaBdt: 60,
  deliveryOutsideDhakaBdt: 120,
  requireAdvanceOutsideDhaka: true,
  bkashNumber: null,
  bkashAccountType: "PERSONAL",
  nagadNumber: null,
  nagadAccountType: "PERSONAL",
  bundle3x15mlPriceBdt: 1099,
  bundle3x30mlPriceBdt: 1999,
  minStandaloneTesters: 3,
  freeTesterOn3x15mlEnabled: true,
  freeTesterEvery15mlCount: 3,
  freeTesterAppliesToBundle: true,
  updatedBy: null,
  updatedAt: null,
};

/**
 * Strictly selects ONLY public checkout delivery, receiving wallet, and promo
 * rule fields. Never reads or returns updatedById, updatedAt, internal IDs, or
 * cost fields. Returns null for unset wallets — never fake/hardcoded numbers.
 */
export async function getPublicCheckoutSettings(): Promise<PublicCheckoutSettingsDto> {
  const row = await prisma.storeSettings.findUnique({
    where: { id: 1 },
    select: {
      deliveryInsideDhakaBdt: true,
      deliveryOutsideDhakaBdt: true,
      requireAdvanceOutsideDhaka: true,
      bkashNumber: true,
      bkashAccountType: true,
      nagadNumber: true,
      nagadAccountType: true,
      bundle3x15mlPriceBdt: true,
      bundle3x30mlPriceBdt: true,
      minStandaloneTesters: true,
      freeTesterOn3x15mlEnabled: true,
      freeTesterEvery15mlCount: true,
      freeTesterAppliesToBundle: true,
    },
  });

  if (!row) {
    return {
      delivery: {
        insideDhakaBdt: 60,
        outsideDhakaBdt: 120,
        requireAdvanceOutsideDhaka: true,
      },
      wallets: {
        bkash: null,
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
    };
  }

  return {
    delivery: {
      insideDhakaBdt: row.deliveryInsideDhakaBdt,
      outsideDhakaBdt: row.deliveryOutsideDhakaBdt,
      requireAdvanceOutsideDhaka: row.requireAdvanceOutsideDhaka,
    },
    wallets: {
      bkash: row.bkashNumber
        ? {
            number: row.bkashNumber,
            accountType: mapWalletAccountTypeLabel(row.bkashAccountType),
          }
        : null,
      nagad: row.nagadNumber
        ? {
            number: row.nagadNumber,
            accountType: mapWalletAccountTypeLabel(row.nagadAccountType),
          }
        : null,
    },
    promos: {
      bundle3x15mlPriceBdt: row.bundle3x15mlPriceBdt,
      bundle3x30mlPriceBdt: row.bundle3x30mlPriceBdt,
      minStandaloneTesters: row.minStandaloneTesters,
      freeTesterOn3x15mlEnabled: row.freeTesterOn3x15mlEnabled,
      freeTesterEvery15mlCount: row.freeTesterEvery15mlCount,
      freeTesterAppliesToBundle: row.freeTesterAppliesToBundle,
    },
  };
}

export async function getAdminStoreSettings(): Promise<AdminStoreSettingsResponseDto> {
  const [row, auditLogs] = await Promise.all([
    prisma.storeSettings.findUnique({
      where: { id: 1 },
      include: {
        updatedBy: { select: { id: true, name: true } },
      },
    }),
    prisma.auditLog.findMany({
      where: { entityType: "STORE_SETTINGS", entityId: "1" },
      orderBy: { createdAt: "desc" },
      take: 20,
      include: {
        actorUser: { select: { name: true } },
      },
    }),
  ]);

  const settings: AdminStoreSettingsDto = row
    ? {
        deliveryInsideDhakaBdt: row.deliveryInsideDhakaBdt,
        deliveryOutsideDhakaBdt: row.deliveryOutsideDhakaBdt,
        requireAdvanceOutsideDhaka: row.requireAdvanceOutsideDhaka,
        bkashNumber: row.bkashNumber,
        bkashAccountType: row.bkashAccountType,
        nagadNumber: row.nagadNumber,
        nagadAccountType: row.nagadAccountType,
        bundle3x15mlPriceBdt: row.bundle3x15mlPriceBdt,
        bundle3x30mlPriceBdt: row.bundle3x30mlPriceBdt,
        minStandaloneTesters: row.minStandaloneTesters,
        freeTesterOn3x15mlEnabled: row.freeTesterOn3x15mlEnabled,
        freeTesterEvery15mlCount: row.freeTesterEvery15mlCount,
        freeTesterAppliesToBundle: row.freeTesterAppliesToBundle,
        updatedBy: row.updatedBy
          ? { id: row.updatedBy.id, name: row.updatedBy.name }
          : null,
        updatedAt: row.updatedAt.toISOString(),
      }
    : { ...DEFAULT_ADMIN_STORE_SETTINGS };

  return {
    settings,
    auditLogs: auditLogs.map((log) => ({
      id: log.id,
      action: log.action,
      actorName: log.actorUser?.name ?? null,
      beforeData: log.beforeData,
      afterData: log.afterData,
      createdAt: log.createdAt.toISOString(),
    })),
  };
}

export async function updateAdminStoreSettings(
  input: AdminUpdateStoreSettingsInput,
  actorUserId: string,
  options: SettingsServiceOptions = {},
): Promise<AdminStoreSettingsResponseDto> {
  const changed = await prisma.$transaction(async (tx) => {
    const existing = await tx.storeSettings.upsert({
      where: { id: 1 },
      create: { id: 1 },
      update: {},
    });

    const updateData: Prisma.StoreSettingsUncheckedUpdateInput = {};
    const beforeData: Record<string, string | number | boolean | null> = {};
    const afterData: Record<string, string | number | boolean | null> = {};

    function applyIfChanged<K extends keyof AdminUpdateStoreSettingsInput>(
      key: K,
    ) {
      const nextVal = input[key];
      if (nextVal === undefined) return;
      const prevVal = existing[key];
      if (nextVal === prevVal) return;

      (updateData as Record<string, unknown>)[key] = nextVal;
      beforeData[key] = prevVal as string | number | boolean | null;
      afterData[key] = nextVal as string | number | boolean | null;
    }

    applyIfChanged("deliveryInsideDhakaBdt");
    applyIfChanged("deliveryOutsideDhakaBdt");
    applyIfChanged("requireAdvanceOutsideDhaka");
    applyIfChanged("bkashNumber");
    applyIfChanged("bkashAccountType");
    applyIfChanged("nagadNumber");
    applyIfChanged("nagadAccountType");
    applyIfChanged("bundle3x15mlPriceBdt");
    applyIfChanged("bundle3x30mlPriceBdt");
    applyIfChanged("minStandaloneTesters");
    applyIfChanged("freeTesterOn3x15mlEnabled");
    applyIfChanged("freeTesterEvery15mlCount");
    applyIfChanged("freeTesterAppliesToBundle");

    if (Object.keys(afterData).length === 0) {
      return false;
    }

    updateData.updatedById = actorUserId;

    await tx.storeSettings.update({
      where: { id: 1 },
      data: updateData,
    });

    await tx.auditLog.create({
      data: {
        actorUserId,
        entityType: "STORE_SETTINGS",
        entityId: "1",
        action: "STORE_SETTINGS_UPDATED",
        beforeData,
        afterData,
      },
    });

    return true;
  });

  if (changed && options.revalidatePublicProducts) {
    try {
      await options.revalidatePublicProducts();
    } catch {
      // Best-effort revalidation — never fail a committed settings update
    }
  }

  return getAdminStoreSettings();
}
