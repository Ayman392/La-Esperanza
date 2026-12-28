export type PublicPerfumeGender = "MEN" | "WOMEN" | "UNISEX";
export type PublicVariantSize = "BOTTLE_15ML" | "BOTTLE_30ML" | "TESTER_1_5ML";

export interface PublicProductVariant {
  id: string;
  sku: string;
  sizeType: PublicVariantSize;
  sizeLabel: string;
  priceBdt: number;
  inStock: boolean;
}

export interface PublicProduct {
  id: string;
  slug: string;
  name: string;
  inspiredBy: string;
  gender: PublicPerfumeGender;
  concentration: string;
  description: string | null;
  topNotes: string[];
  heartNotes: string[];
  baseNotes: string[];
  longevity: string | null;
  projection: string | null;
  seasons: string[];
  occasions: string[];
  imageUrls: string[];
  inStock: boolean;
  variants: PublicProductVariant[];
}

export interface PublicProductListResponse {
  items: PublicProduct[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export const GENDER_LABELS: Record<PublicPerfumeGender, string> = {
  MEN: "Men",
  WOMEN: "Women",
  UNISEX: "Unisex",
};

export function formatBdt(amount: number): string {
  return `৳${amount.toLocaleString("en-US")}`;
}

export function getCardDisplayVariant(
  product: PublicProduct,
): PublicProductVariant | null {
  const bottle15 = product.variants.find((v) => v.sizeType === "BOTTLE_15ML");
  if (bottle15) return bottle15;

  const bottle30 = product.variants.find((v) => v.sizeType === "BOTTLE_30ML");
  if (bottle30) return bottle30;

  return product.variants[0] ?? null;
}

export function getDefaultDialogVariant(
  product: PublicProduct,
): PublicProductVariant | null {
  const bottle15 = product.variants.find((v) => v.sizeType === "BOTTLE_15ML");
  if (bottle15) return bottle15;
  return product.variants[0] ?? null;
}

export function buildWhatsAppOrderHref(
  rawBaseUrl: string | undefined,
  product: PublicProduct,
  variant: PublicProductVariant | null,
): string | null {
  if (!rawBaseUrl) return null;
  const trimmed = rawBaseUrl.trim();
  if (!trimmed) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== "https:") {
    return null;
  }

  let message: string;
  if (variant && variant.inStock) {
    message = `Hello LA ESPERANZA, I would like to order ${product.name} (${variant.sizeLabel} - ${formatBdt(variant.priceBdt)}).`;
  } else if (variant) {
    message = `Hello LA ESPERANZA, when will ${product.name} (${variant.sizeLabel}) be back in stock?`;
  } else {
    message = `Hello LA ESPERANZA, I would like to ask about ${product.name}.`;
  }

  parsed.searchParams.set("text", message);
  return parsed.toString();
}
