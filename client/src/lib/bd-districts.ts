/**
 * All 64 official districts of Bangladesh.
 * Dhaka is listed first for quick selection, followed by the remaining 63
 * districts in alphabetical order.
 */
export const BANGLADESH_DISTRICTS: readonly string[] = [
  "Dhaka",
  "Bagerhat",
  "Bandarban",
  "Barguna",
  "Barishal",
  "Bhola",
  "Bogura",
  "Brahmanbaria",
  "Chandpur",
  "Chapainawabganj",
  "Chattogram",
  "Chuadanga",
  "Cox's Bazar",
  "Cumilla",
  "Dinajpur",
  "Faridpur",
  "Feni",
  "Gaibandha",
  "Gazipur",
  "Gopalganj",
  "Habiganj",
  "Jamalpur",
  "Jashore",
  "Jhalokati",
  "Jhenaidah",
  "Joypurhat",
  "Khagrachhari",
  "Khulna",
  "Kishoreganj",
  "Kurigram",
  "Kushtia",
  "Lakshmipur",
  "Lalmonirhat",
  "Madaripur",
  "Magura",
  "Manikganj",
  "Meherpur",
  "Moulvibazar",
  "Munshiganj",
  "Mymensingh",
  "Naogaon",
  "Narail",
  "Narayanganj",
  "Narsingdi",
  "Natore",
  "Netrokona",
  "Nilphamari",
  "Noakhali",
  "Pabna",
  "Panchagarh",
  "Patuakhali",
  "Pirojpur",
  "Rajbari",
  "Rajshahi",
  "Rangamati",
  "Rangpur",
  "Satkhira",
  "Shariatpur",
  "Sherpur",
  "Sirajganj",
  "Sunamganj",
  "Sylhet",
  "Tangail",
  "Thakurgaon",
] as const;

const BD_PHONE_REGEX = /^01[3-9]\d{8}$/;

/**
 * Normalizes a Bangladesh mobile number into canonical 11-digit 01XXXXXXXXX
 * format, or returns null when invalid.
 * Accepts 01712345678, 01712-345678, +8801712345678, 8801712345678, or 008801712345678.
 */
export function normalizeBangladeshPhone(raw: string): string | null {
  const digits = raw.replace(/\D/g, "");
  let normalized = digits;

  if (digits.startsWith("880") && digits.length === 13) {
    normalized = digits.slice(2);
  } else if (digits.startsWith("00880") && digits.length === 15) {
    normalized = digits.slice(4);
  }

  return BD_PHONE_REGEX.test(normalized) ? normalized : null;
}

const BASIC_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isValidOptionalEmail(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return true;
  return BASIC_EMAIL_REGEX.test(trimmed);
}
