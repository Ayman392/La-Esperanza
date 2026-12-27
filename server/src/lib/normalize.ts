const BD_PHONE_REGEX = /^01[3-9]\d{8}$/;

/**
 * Normalizes Bangladesh mobile numbers into canonical 11-digit format: 01XXXXXXXXX.
 * Accepts inputs such as "+880 1712-345678", "8801712345678", or "01712345678".
 */
export function normalizeBdPhone(raw: string): string {
  const digits = raw.replace(/[\s\-()]/g, "").replace(/^\+/, "");
  const normalized = digits.startsWith("880")
    ? `0${digits.slice(3)}`
    : digits;

  if (!BD_PHONE_REGEX.test(normalized)) {
    throw new Error(
      "Phone number must be a valid Bangladesh mobile number (01XXXXXXXXX)",
    );
  }

  return normalized;
}

/**
 * Normalizes bKash/Nagad transaction IDs (trim + uppercase) before uniqueness checks.
 */
export function normalizeTransactionId(raw: string): string {
  const normalized = raw.trim().toUpperCase();

  if (normalized.length === 0) {
    throw new Error("Transaction ID cannot be empty");
  }

  return normalized;
}
