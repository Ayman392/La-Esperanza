export interface PublicDeliverySettings {
  insideDhakaBdt: number;
  outsideDhakaBdt: number;
  requireAdvanceOutsideDhaka: boolean;
}

export const FALLBACK_DELIVERY_SETTINGS: PublicDeliverySettings = {
  insideDhakaBdt: 60,
  outsideDhakaBdt: 120,
  requireAdvanceOutsideDhaka: true,
};
