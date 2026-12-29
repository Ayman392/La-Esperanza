export type AdminWalletAccountType = "PERSONAL" | "MERCHANT" | "AGENT";

export interface AdminStoreSettings {
  deliveryInsideDhakaBdt: number;
  deliveryOutsideDhakaBdt: number;
  requireAdvanceOutsideDhaka: boolean;
  bkashNumber: string | null;
  bkashAccountType: AdminWalletAccountType;
  nagadNumber: string | null;
  nagadAccountType: AdminWalletAccountType;
  bundle3x15mlPriceBdt: number;
  bundle3x30mlPriceBdt: number;
  minStandaloneTesters: number;
  freeTesterOn3x15mlEnabled: boolean;
  freeTesterEvery15mlCount: number;
  freeTesterAppliesToBundle: boolean;
  updatedBy: { id: string; name: string } | null;
  updatedAt: string | null;
}

export interface AdminStoreSettingsAuditLog {
  id: string;
  action: string;
  actorName: string | null;
  beforeData: Record<string, unknown> | null;
  afterData: Record<string, unknown> | null;
  createdAt: string;
}

export interface AdminStoreSettingsResponse {
  settings: AdminStoreSettings;
  auditLogs: AdminStoreSettingsAuditLog[];
}

export const WALLET_ACCOUNT_TYPE_LABELS: Record<
  AdminWalletAccountType,
  string
> = {
  PERSONAL: "Personal (Send Money)",
  MERCHANT: "Merchant (Payment)",
  AGENT: "Agent (Cash Out)",
};
