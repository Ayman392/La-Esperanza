export interface PublicReview {
  id: string;
  quote: string;
  authorName: string;
  authorMeta: string | null;
  rating: number | null;
  imageUrl: string | null;
  productName: string | null;
}

export function getAuthorInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  const first = parts[0]?.charAt(0) ?? "";
  const second = parts.length > 1 ? (parts[parts.length - 1]?.charAt(0) ?? "") : "";
  return (first + second).toUpperCase();
}
