const BD_PHONE_REGEX = /^01[3-9]\d{8}$/;
const TRANSACTION_ID_REGEX = /^[A-Z0-9]{6,20}$/;

/**
 * Normalizes Bangladesh mobile numbers into canonical 11-digit format: 01XXXXXXXXX.
 * Accepts inputs such as "+880 1712-345678", "8801712345678", "008801712345678",
 * or "01712345678". Matches client/src/lib/bd-districts.ts.
 */
export function tryNormalizeBdPhone(raw: string): string | null {
  const digits = raw.replace(/\D/g, "");
  let normalized = digits;

  if (digits.startsWith("880") && digits.length === 13) {
    normalized = digits.slice(2);
  } else if (digits.startsWith("00880") && digits.length === 15) {
    normalized = digits.slice(4);
  }

  return BD_PHONE_REGEX.test(normalized) ? normalized : null;
}

export function normalizeBdPhone(raw: string): string {
  const normalized = tryNormalizeBdPhone(raw);
  if (!normalized) {
    throw new Error(
      "Phone number must be a valid Bangladesh mobile number (01XXXXXXXXX)",
    );
  }
  return normalized;
}

/**
 * Normalizes bKash/Nagad transaction IDs (strip spaces/hyphens + uppercase)
 * before format & unique DB checks. Matches client/src/lib/checkout-payment.ts.
 */
export function tryNormalizeTransactionId(raw: string): string | null {
  const normalized = raw.replace(/[\s-]+/g, "").toUpperCase();
  return TRANSACTION_ID_REGEX.test(normalized) ? normalized : null;
}

export function normalizeTransactionId(raw: string): string {
  const normalized = tryNormalizeTransactionId(raw);
  if (!normalized) {
    throw new Error(
      "Transaction ID must be 6-20 letters and numbers (e.g. BL72X9K4MQ)",
    );
  }
  return normalized;
}
