export type TrackedOrderStatus =
  | "NEW"
  | "CONFIRMED"
  | "PACKED"
  | "SENT_TO_PATHAO"
  | "DELIVERED"
  | "CANCELLED"
  | "RETURNED";

export type TrackedDeliveryArea =
  | "INSIDE_DHAKA"
  | "OUTSIDE_DHAKA"
  | "IN_PERSON";

export type TrackedPaymentStatus =
  | "UNPAID"
  | "PENDING_VERIFICATION"
  | "PARTIALLY_PAID"
  | "PAID"
  | "DUE_FROM_COURIER"
  | "DUE_FROM_CUSTOMER"
  | "REFUNDED";

export type TrackedItemType = "STANDARD" | "BUNDLE_ITEM" | "FREE_TESTER";

export interface TrackedOrderTimestamps {
  createdAt: string;
  confirmedAt: string | null;
  packedAt: string | null;
  dispatchedAt: string | null;
  deliveredAt: string | null;
  cancelledAt: string | null;
  returnedAt: string | null;
}

export interface TrackedOrderItem {
  itemType: TrackedItemType;
  productName: string;
  sizeLabel: string;
  quantity: number;
}

export interface TrackedOrder {
  orderNumber: string;
  status: TrackedOrderStatus;
  deliveryArea: TrackedDeliveryArea;
  totalBdt: number;
  courierName: string | null;
  trackingNumber: string | null;
  paymentStatus: TrackedPaymentStatus;
  timestamps: TrackedOrderTimestamps;
  items: TrackedOrderItem[];
}

export interface TrackOrderResponse {
  order: TrackedOrder;
}

export interface TrackOrderFieldErrors {
  orderNumber?: string[];
  phone?: string[];
}

export class TrackOrderApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly fieldErrors?: TrackOrderFieldErrors;

  constructor(
    status: number,
    code: string,
    message: string,
    fieldErrors?: TrackOrderFieldErrors,
  ) {
    super(message);
    this.name = "TrackOrderApiError";
    this.status = status;
    this.code = code;
    this.fieldErrors = fieldErrors;
  }
}

const TRACK_TIMEOUT_MS = 15_000;

export function sanitizeOrderNumberInput(raw: string): string {
  return raw.trim().toUpperCase().slice(0, 40);
}

export function isValidOrderNumberInput(raw: string): boolean {
  const cleaned = raw.trim().toUpperCase();
  return cleaned.length >= 4 && cleaned.length <= 40;
}

export async function fetchTrackedOrder(params: {
  orderNumber: string;
  phone: string;
  signal?: AbortSignal;
}): Promise<TrackedOrder> {
  const controller = new AbortController();
  let timedOut = false;

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, TRACK_TIMEOUT_MS);

  const onCallerAbort = () => controller.abort();
  if (params.signal) {
    if (params.signal.aborted) {
      clearTimeout(timer);
      throw new DOMException("Aborted", "AbortError");
    }
    params.signal.addEventListener("abort", onCallerAbort, { once: true });
  }

  const query = new URLSearchParams({
    orderNumber: params.orderNumber.trim().toUpperCase(),
    phone: params.phone.trim(),
  });

  try {
    const response = await fetch(`/api/orders/track?${query.toString()}`, {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
      signal: controller.signal,
    });

    const data = (await response.json().catch(() => null)) as
      | TrackOrderResponse
      | {
          error?: string;
          code?: string;
          details?: TrackOrderFieldErrors;
        }
      | null;

    if (!response.ok) {
      const errBody =
        data && typeof data === "object" && "error" in data ? data : null;
      const code =
        errBody?.code ??
        (response.status === 429
          ? "RATE_LIMIT_EXCEEDED"
          : response.status === 404
            ? "ORDER_NOT_FOUND"
            : "TRACK_REQUEST_FAILED");
      const message =
        errBody?.error ??
        (response.status === 429
          ? "Too many order tracking requests. Please try again later."
          : response.status === 404
            ? "No order found matching that order number and phone number."
            : "Could not look up your order right now. Please try again.");

      throw new TrackOrderApiError(
        response.status,
        code,
        message,
        errBody?.details,
      );
    }

    if (!data || !("order" in data) || !data.order) {
      throw new TrackOrderApiError(
        502,
        "INVALID_RESPONSE",
        "Unexpected response from the server. Please try again.",
      );
    }

    return data.order;
  } catch (err) {
    if (err instanceof TrackOrderApiError) {
      throw err;
    }
    if (timedOut) {
      throw new TrackOrderApiError(
        408,
        "TIMEOUT",
        "The request took too long. Please check your connection and try again.",
      );
    }
    if (err instanceof DOMException && err.name === "AbortError") {
      throw err;
    }
    throw new TrackOrderApiError(
      0,
      "NETWORK_ERROR",
      "Could not connect to check your order. Please try again.",
    );
  } finally {
    clearTimeout(timer);
    if (params.signal) {
      params.signal.removeEventListener("abort", onCallerAbort);
    }
  }
}

export function getTrackedOrderStatusLabel(status: TrackedOrderStatus): string {
  switch (status) {
    case "NEW":
      return "Order Placed";
    case "CONFIRMED":
      return "Confirmed";
    case "PACKED":
      return "Packed";
    case "SENT_TO_PATHAO":
      return "Shipped";
    case "DELIVERED":
      return "Delivered";
    case "CANCELLED":
      return "Cancelled";
    case "RETURNED":
      return "Returned";
  }
}

export function getTrackedDeliveryAreaLabel(area: TrackedDeliveryArea): string {
  switch (area) {
    case "INSIDE_DHAKA":
      return "Inside Dhaka Delivery";
    case "OUTSIDE_DHAKA":
      return "Outside Dhaka Delivery";
    case "IN_PERSON":
      return "In-Person Purchase";
  }
}

export function getTrackedPaymentLabel(
  paymentStatus: TrackedPaymentStatus,
  deliveryArea: TrackedDeliveryArea,
  orderStatus: TrackedOrderStatus,
): string {
  switch (paymentStatus) {
    case "PENDING_VERIFICATION":
      return "Payment pending verification";
    case "UNPAID":
      return deliveryArea === "IN_PERSON"
        ? "Pay in person"
        : "Cash on Delivery";
    case "DUE_FROM_COURIER":
      return orderStatus === "DELIVERED"
        ? "Collected on delivery (confirming)"
        : "Cash on Delivery";
    case "DUE_FROM_CUSTOMER":
      return "Payment due";
    case "PARTIALLY_PAID":
      return deliveryArea === "IN_PERSON"
        ? "Partially paid"
        : "Partially paid (rest on delivery)";
    case "PAID":
      return "Paid";
    case "REFUNDED":
      return "Refunded";
  }
}

export function formatTrackedDhakaDateTime(iso: string | null): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;

  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Dhaka",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(date);
}

export type TimelineStepState = "completed" | "current" | "upcoming" | "terminal";

export interface TrackTimelineStep {
  key: string;
  label: string;
  timestampIso: string | null;
  state: TimelineStepState;
}

/**
 * Builds the public tracking timeline strictly from actual nullable timestamps.
 * For CANCELLED / RETURNED orders, only completed steps with real timestamps
 * are included before the terminal step so skipped steps are never marked done.
 */
export function buildOrderTimeline(order: TrackedOrder): TrackTimelineStep[] {
  const { timestamps, status } = order;

  const progression: Array<{
    key: TrackedOrderStatus;
    label: string;
    timestampIso: string | null;
  }> = [
    { key: "NEW", label: "Order Placed", timestampIso: timestamps.createdAt },
    {
      key: "CONFIRMED",
      label: "Confirmed",
      timestampIso: timestamps.confirmedAt,
    },
    { key: "PACKED", label: "Packed", timestampIso: timestamps.packedAt },
    {
      key: "SENT_TO_PATHAO",
      label: "Shipped",
      timestampIso: timestamps.dispatchedAt,
    },
    {
      key: "DELIVERED",
      label: "Delivered",
      timestampIso: timestamps.deliveredAt,
    },
  ];

  if (status === "CANCELLED" || status === "RETURNED") {
    const completedSteps: TrackTimelineStep[] = progression
      .filter((step) => step.timestampIso !== null)
      .map((step) => ({
        key: step.key,
        label: step.label,
        timestampIso: step.timestampIso,
        state: "completed",
      }));

    completedSteps.push({
      key: status,
      label: status === "CANCELLED" ? "Cancelled" : "Returned",
      timestampIso:
        status === "CANCELLED" ? timestamps.cancelledAt : timestamps.returnedAt,
      state: "terminal",
    });

    return completedSteps;
  }

  let lastTimestampIndex = -1;
  progression.forEach((step, idx) => {
    if (step.timestampIso !== null) {
      lastTimestampIndex = idx;
    }
  });

  const currentIdx = progression.findIndex((step) => step.key === status);
  const activeIdx =
    currentIdx !== -1 && progression[currentIdx]?.timestampIso !== null
      ? currentIdx
      : lastTimestampIndex;

  return progression.map((step, idx) => {
    if (step.timestampIso === null) {
      return {
        key: step.key,
        label: step.label,
        timestampIso: null,
        state: "upcoming",
      };
    }

    if (idx === activeIdx) {
      return {
        key: step.key,
        label: step.label,
        timestampIso: step.timestampIso,
        state: status === "DELIVERED" ? "completed" : "current",
      };
    }

    return {
      key: step.key,
      label: step.label,
      timestampIso: step.timestampIso,
      state: "completed",
    };
  });
}
