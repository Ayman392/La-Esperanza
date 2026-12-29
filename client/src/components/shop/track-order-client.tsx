"use client";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { normalizeBangladeshPhone } from "@/lib/bd-districts";
import { buildWhatsAppOrderSupportHref } from "@/lib/checkout-api";
import { formatBdtWhole } from "@/lib/checkout-payment";
import {
  buildOrderTimeline,
  fetchTrackedOrder,
  formatTrackedDhakaDateTime,
  getTrackedDeliveryAreaLabel,
  getTrackedOrderStatusLabel,
  getTrackedPaymentLabel,
  isValidOrderNumberInput,
  sanitizeOrderNumberInput,
  TrackOrderApiError,
  type TrackedOrder,
} from "@/lib/track-order-api";
import { cn } from "@/lib/utils";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Circle,
  Clock,
  Copy,
  Hash,
  Loader2,
  MessageCircle,
  Package,
  Phone,
  RotateCcw,
  Search,
  ShoppingBag,
  Truck,
  Wallet,
  XCircle,
} from "lucide-react";
import Link from "next/link";
import { type FormEvent, useEffect, useMemo, useRef, useState } from "react";
import "@/components/ui/checkout-block.css";

interface TrackOrderClientProps {
  initialOrderNumber?: string;
}

interface FormFieldErrors {
  orderNumber?: string;
  phone?: string;
}

export function TrackOrderClient({
  initialOrderNumber = "",
}: TrackOrderClientProps) {
  const [orderNumber, setOrderNumber] = useState(
    sanitizeOrderNumberInput(initialOrderNumber),
  );
  const [phone, setPhone] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FormFieldErrors>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [trackedOrder, setTrackedOrder] = useState<TrackedOrder | null>(null);

  const [copiedOrderNumber, setCopiedOrderNumber] = useState(false);
  const [copiedTrackingNumber, setCopiedTrackingNumber] = useState(false);

  const submittingRef = useRef(false);
  const abortControllerRef = useRef<AbortController | null>(null);
  const orderInputRef = useRef<HTMLInputElement>(null);
  const resultHeadingRef = useRef<HTMLHeadingElement>(null);
  const orderCopyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const trackingCopyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
      if (orderCopyTimerRef.current) clearTimeout(orderCopyTimerRef.current);
      if (trackingCopyTimerRef.current) {
        clearTimeout(trackingCopyTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (trackedOrder) {
      resultHeadingRef.current?.focus();
    }
  }, [trackedOrder]);

  const timelineSteps = useMemo(
    () => (trackedOrder ? buildOrderTimeline(trackedOrder) : []),
    [trackedOrder],
  );

  const whatsappSupportHref = useMemo(
    () =>
      trackedOrder
        ? buildWhatsAppOrderSupportHref(
            process.env.NEXT_PUBLIC_WHATSAPP_URL,
            trackedOrder.orderNumber,
          )
        : null,
    [trackedOrder],
  );

  async function handleCopyText(
    value: string,
    target: "orderNumber" | "trackingNumber",
  ) {
    try {
      await navigator.clipboard.writeText(value);
      if (target === "orderNumber") {
        setCopiedOrderNumber(true);
        if (orderCopyTimerRef.current) clearTimeout(orderCopyTimerRef.current);
        orderCopyTimerRef.current = setTimeout(
          () => setCopiedOrderNumber(false),
          1800,
        );
      } else {
        setCopiedTrackingNumber(true);
        if (trackingCopyTimerRef.current) {
          clearTimeout(trackingCopyTimerRef.current);
        }
        trackingCopyTimerRef.current = setTimeout(
          () => setCopiedTrackingNumber(false),
          1800,
        );
      }
    } catch {
      if (target === "orderNumber") {
        setCopiedOrderNumber(false);
      } else {
        setCopiedTrackingNumber(false);
      }
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submittingRef.current) return;

    const cleanedOrderNumber = sanitizeOrderNumberInput(orderNumber);
    const normalizedPhone = normalizeBangladeshPhone(phone);

    const nextErrors: FormFieldErrors = {};
    if (!isValidOrderNumberInput(cleanedOrderNumber)) {
      nextErrors.orderNumber =
        "Enter your order number (e.g. LE-261229-4K9P).";
    }
    if (!normalizedPhone) {
      nextErrors.phone =
        "Enter the 11-digit Bangladesh mobile number used on the order.";
    }

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      setServerError(null);
      return;
    }

    setFieldErrors({});
    setServerError(null);
    setOrderNumber(cleanedOrderNumber);

    submittingRef.current = true;
    setIsLoading(true);

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const order = await fetchTrackedOrder({
        orderNumber: cleanedOrderNumber,
        phone: normalizedPhone!,
        signal: controller.signal,
      });

      setTrackedOrder(order);
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        return;
      }

      setTrackedOrder(null);

      if (err instanceof TrackOrderApiError) {
        if (err.code === "VALIDATION_ERROR" && err.fieldErrors) {
          const mapped: FormFieldErrors = {};
          if (err.fieldErrors.orderNumber?.[0]) {
            mapped.orderNumber = err.fieldErrors.orderNumber[0];
          }
          if (err.fieldErrors.phone?.[0]) {
            mapped.phone = err.fieldErrors.phone[0];
          }
          if (Object.keys(mapped).length > 0) {
            setFieldErrors(mapped);
          } else {
            setServerError(err.message);
          }
        } else {
          setServerError(err.message);
        }
      } else {
        setServerError(
          "Could not look up your order right now. Please try again.",
        );
      }
    } finally {
      submittingRef.current = false;
      setIsLoading(false);
    }
  }

  function handleCheckAnother() {
    setTrackedOrder(null);
    setServerError(null);
    setFieldErrors({});
    setOrderNumber("");
    setPhone("");
    setCopiedOrderNumber(false);
    setCopiedTrackingNumber(false);
    orderInputRef.current?.focus();
  }

  const isTerminalStatus =
    trackedOrder?.status === "CANCELLED" || trackedOrder?.status === "RETURNED";

  return (
    <div className="le-checkout mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 pt-24 pb-12 sm:px-6 sm:pt-28">
      {/* Header */}
      <div className="flex flex-col items-start gap-3">
        <Button
          asChild
          className="-ml-2 text-muted-foreground hover:text-foreground"
          size="sm"
          variant="ghost"
        >
          <Link href="/#collection">
            <ArrowLeft aria-hidden="true" className="size-4" />
            Back to Shop
          </Link>
        </Button>

        <div className="flex flex-col gap-1.5">
          <h1 className="font-serif text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
            Track Your Order
          </h1>
          <p className="text-sm text-muted-foreground">
            Enter your LA ESPERANZA order number and the phone number used at
            checkout to see your latest status.
          </p>
        </div>
      </div>

      {/* Lookup Form Card */}
      <Card>
        <CardHeader className="pb-4">
          <h2 className="flex items-center gap-2 font-serif text-xl font-semibold text-foreground">
            <Search aria-hidden="true" className="size-4 text-primary" />
            Order Lookup
          </h2>
        </CardHeader>

        <form className="flex flex-col gap-5" noValidate onSubmit={handleSubmit}>
          <CardContent className="flex flex-col gap-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-2">
                <Label className="text-foreground" htmlFor="track-order-number">
                  Order Number *
                </Label>
                <div className="relative">
                  <Hash
                    aria-hidden="true"
                    className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground"
                  />
                  <Input
                    aria-describedby={
                      fieldErrors.orderNumber
                        ? "track-order-number-error"
                        : undefined
                    }
                    aria-invalid={Boolean(fieldErrors.orderNumber)}
                    autoCapitalize="characters"
                    autoComplete="off"
                    className="le-checkout-input h-11 pl-10 font-mono uppercase"
                    disabled={isLoading}
                    id="track-order-number"
                    maxLength={40}
                    onChange={(event) => {
                      setOrderNumber(event.target.value);
                      if (fieldErrors.orderNumber) {
                        setFieldErrors((prev) => ({
                          ...prev,
                          orderNumber: undefined,
                        }));
                      }
                      if (serverError) setServerError(null);
                    }}
                    placeholder="LE-261229-4K9P"
                    ref={orderInputRef}
                    required
                    spellCheck={false}
                    type="text"
                    value={orderNumber}
                  />
                </div>
                {fieldErrors.orderNumber ? (
                  <p
                    className="le-checkout-error-text text-xs"
                    id="track-order-number-error"
                  >
                    {fieldErrors.orderNumber}
                  </p>
                ) : null}
              </div>

              <div className="flex flex-col gap-2">
                <Label className="text-foreground" htmlFor="track-phone">
                  Phone Number *
                </Label>
                <div className="relative">
                  <Phone
                    aria-hidden="true"
                    className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground"
                  />
                  <Input
                    aria-describedby={
                      fieldErrors.phone ? "track-phone-error" : undefined
                    }
                    aria-invalid={Boolean(fieldErrors.phone)}
                    autoComplete="tel"
                    className="le-checkout-input h-11 pl-10"
                    disabled={isLoading}
                    id="track-phone"
                    inputMode="tel"
                    onChange={(event) => {
                      setPhone(event.target.value);
                      if (fieldErrors.phone) {
                        setFieldErrors((prev) => ({
                          ...prev,
                          phone: undefined,
                        }));
                      }
                      if (serverError) setServerError(null);
                    }}
                    placeholder="01712-345678"
                    required
                    type="tel"
                    value={phone}
                  />
                </div>
                {fieldErrors.phone ? (
                  <p
                    className="le-checkout-error-text text-xs"
                    id="track-phone-error"
                  >
                    {fieldErrors.phone}
                  </p>
                ) : null}
              </div>
            </div>

            {serverError ? (
              <div
                className="le-checkout-error-banner flex items-start gap-2.5 rounded-lg border p-3.5 text-sm"
                role="alert"
              >
                <AlertTriangle
                  aria-hidden="true"
                  className="mt-0.5 size-4 shrink-0 text-[var(--co-error)]"
                />
                <span>{serverError}</span>
              </div>
            ) : null}
          </CardContent>

          <CardFooter className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-5">
            <p className="text-xs text-muted-foreground">
              Both order number and matching phone are required for privacy.
            </p>
            <Button
              className="flex min-w-36 items-center gap-2"
              disabled={isLoading}
              size="lg"
              type="submit"
            >
              {isLoading ? (
                <>
                  <Loader2
                    aria-hidden="true"
                    className="size-4 animate-spin"
                  />
                  Checking…
                </>
              ) : (
                <>
                  <Search aria-hidden="true" className="size-4" />
                  Track Order
                </>
              )}
            </Button>
          </CardFooter>
        </form>
      </Card>

      {/* Order Result Card */}
      {trackedOrder ? (
        <Card className="flex flex-col gap-6">
          <CardHeader className="flex flex-col gap-4 border-b border-border pb-6">
            <div className="flex items-center gap-3">
              <div
                className={cn(
                  "le-checkout-summary-box flex size-11 shrink-0 items-center justify-center rounded-full border",
                  isTerminalStatus
                    ? "border-[var(--co-error-border)]"
                    : "border-primary/50",
                )}
              >
                {isTerminalStatus ? (
                  <XCircle
                    aria-hidden="true"
                    className="size-6 text-[var(--co-error)]"
                  />
                ) : trackedOrder.status === "DELIVERED" ? (
                  <CheckCircle2
                    aria-hidden="true"
                    className="size-6 text-primary"
                  />
                ) : (
                  <Package
                    aria-hidden="true"
                    className="size-5 text-primary"
                  />
                )}
              </div>

              <h2
                className="font-serif text-2xl font-bold tracking-tight text-foreground outline-none sm:text-3xl"
                ref={resultHeadingRef}
                tabIndex={-1}
              >
                {getTrackedOrderStatusLabel(trackedOrder.status)}
              </h2>
            </div>

            <div className="le-checkout-summary-box flex flex-wrap items-center justify-between gap-3 rounded-lg border p-4">
              <div className="flex flex-col gap-0.5">
                <span className="text-xs tracking-wider text-muted-foreground uppercase">
                  Order Number
                </span>
                <span className="font-mono text-lg font-bold tracking-wide text-primary sm:text-xl">
                  {trackedOrder.orderNumber}
                </span>
              </div>

              <Button
                className="border-border bg-transparent text-foreground hover:bg-accent hover:text-foreground"
                onClick={() =>
                  void handleCopyText(
                    trackedOrder.orderNumber,
                    "orderNumber",
                  )
                }
                size="sm"
                type="button"
                variant="outline"
              >
                {copiedOrderNumber ? (
                  <Check
                    aria-hidden="true"
                    className="mr-1.5 size-4 text-primary"
                  />
                ) : (
                  <Copy aria-hidden="true" className="mr-1.5 size-4" />
                )}
                {copiedOrderNumber ? "Copied" : "Copy"}
              </Button>
            </div>
          </CardHeader>

          <CardContent className="flex flex-col gap-6">
            {/* Status Timeline */}
            <div className="flex flex-col gap-3">
              <h3 className="flex items-center gap-2 font-serif text-xl font-semibold text-foreground">
                <Clock aria-hidden="true" className="size-4 text-primary" />
                Order Progress
              </h3>

              <ol
                aria-label="Order status timeline"
                className="le-checkout-summary-box flex flex-col rounded-lg border p-4"
              >
                {timelineSteps.map((step, index) => {
                  const formattedTime = formatTrackedDhakaDateTime(
                    step.timestampIso,
                  );
                  const isLast = index === timelineSteps.length - 1;
                  const isCompleted = step.state === "completed";
                  const isCurrent = step.state === "current";
                  const isTerminal = step.state === "terminal";

                  return (
                    <li
                      aria-current={isCurrent || isTerminal ? "step" : undefined}
                      className="relative flex items-start gap-3.5 pb-5 last:pb-0"
                      key={step.key}
                    >
                      {!isLast ? (
                        <span
                          aria-hidden="true"
                          className={cn(
                            "absolute top-7 left-[13px] h-[calc(100%-20px)] w-px",
                            isCompleted ? "bg-primary/60" : "bg-border",
                          )}
                        />
                      ) : null}

                      <span
                        aria-hidden="true"
                        className={cn(
                          "relative z-10 mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full border",
                          isCompleted
                            ? "border-primary bg-primary text-primary-foreground"
                            : isCurrent
                              ? "border-primary bg-secondary text-primary"
                              : isTerminal
                                ? "border-[var(--co-error-border)] bg-[var(--co-error-surface)] text-[var(--co-error)]"
                                : "border-border bg-card text-muted-foreground",
                        )}
                      >
                        {isCompleted ? (
                          <Check className="size-3.5" />
                        ) : isTerminal ? (
                          <XCircle className="size-3.5" />
                        ) : isCurrent ? (
                          <span className="size-2 rounded-full bg-primary" />
                        ) : (
                          <Circle className="size-3" />
                        )}
                      </span>

                      <div className="flex min-w-0 flex-1 flex-col gap-0.5 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4">
                        <span
                          className={cn(
                            "text-sm font-medium",
                            isTerminal
                              ? "le-checkout-error-text"
                              : isCompleted || isCurrent
                                ? "text-foreground"
                                : "text-muted-foreground",
                          )}
                        >
                          {step.label}
                        </span>
                        <span className="text-xs tabular-nums text-muted-foreground">
                          {formattedTime ?? "Pending"}
                        </span>
                      </div>
                    </li>
                  );
                })}
              </ol>
            </div>

            {/* Delivery & Payment Summary */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-2">
                <h3 className="flex items-center gap-2 font-serif text-xl font-semibold text-foreground">
                  <Truck aria-hidden="true" className="size-4 text-primary" />
                  Delivery &amp; Courier
                </h3>
                <div className="le-checkout-summary-box flex flex-1 flex-col gap-2 rounded-lg border p-4 text-sm">
                  <p className="font-medium text-foreground">
                    {getTrackedDeliveryAreaLabel(trackedOrder.deliveryArea)}
                  </p>
                  {trackedOrder.courierName || trackedOrder.trackingNumber ? (
                    <div className="flex flex-col gap-1.5 text-xs text-muted-foreground">
                      {trackedOrder.courierName ? (
                        <p>
                          Courier:{" "}
                          <span className="font-medium text-foreground">
                            {trackedOrder.courierName}
                          </span>
                        </p>
                      ) : null}
                      {trackedOrder.trackingNumber ? (
                        <div className="flex flex-wrap items-center gap-2">
                          <span>
                            Tracking:{" "}
                            <span className="font-mono font-medium text-foreground">
                              {trackedOrder.trackingNumber}
                            </span>
                          </span>
                          <Button
                            className="h-7 border-border bg-transparent px-2 text-xs text-foreground hover:bg-accent hover:text-foreground"
                            onClick={() =>
                              void handleCopyText(
                                trackedOrder.trackingNumber!,
                                "trackingNumber",
                              )
                            }
                            size="sm"
                            type="button"
                            variant="outline"
                          >
                            {copiedTrackingNumber ? (
                              <Check
                                aria-hidden="true"
                                className="mr-1 size-3 text-primary"
                              />
                            ) : (
                              <Copy aria-hidden="true" className="mr-1 size-3" />
                            )}
                            {copiedTrackingNumber ? "Copied" : "Copy"}
                          </Button>
                        </div>
                      ) : null}
                    </div>
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      {trackedOrder.deliveryArea === "IN_PERSON"
                        ? "In-person order — no courier tracking required."
                        : "Courier details will appear here once dispatched."}
                    </p>
                  )}
                </div>
              </div>

              <div className="flex flex-col gap-2">
                <h3 className="flex items-center gap-2 font-serif text-xl font-semibold text-foreground">
                  <Wallet aria-hidden="true" className="size-4 text-primary" />
                  Payment Status
                </h3>
                <div className="le-checkout-summary-box flex flex-1 flex-col gap-1.5 rounded-lg border p-4 text-sm">
                  <p className="font-medium text-foreground">
                    {getTrackedPaymentLabel(
                      trackedOrder.paymentStatus,
                      trackedOrder.deliveryArea,
                      trackedOrder.status,
                    )}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Order total:{" "}
                    <span className="font-medium tabular-nums text-foreground">
                      {formatBdtWhole(trackedOrder.totalBdt)}
                    </span>
                  </p>
                </div>
              </div>
            </div>

            {/* Items */}
            <div className="flex flex-col gap-2">
              <h3 className="flex items-center gap-2 font-serif text-xl font-semibold text-foreground">
                <ShoppingBag
                  aria-hidden="true"
                  className="size-4 text-primary"
                />
                Items ({trackedOrder.items.reduce((sum, i) => sum + i.quantity, 0)})
              </h3>
              <ul className="le-checkout-summary-box flex flex-col divide-y divide-border rounded-lg border px-4">
                {trackedOrder.items.map((item, idx) => (
                  <li
                    className="flex items-center justify-between gap-4 py-3 text-sm"
                    key={`${item.productName}-${item.sizeLabel}-${item.itemType}-${idx}`}
                  >
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <span className="font-medium text-foreground">
                        {item.productName}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {item.sizeLabel}
                      </span>
                      {item.itemType === "FREE_TESTER" ? (
                        <Badge
                          className="border border-primary/40 text-[10px]"
                          variant="secondary"
                        >
                          Free Tester
                        </Badge>
                      ) : item.itemType === "BUNDLE_ITEM" ? (
                        <Badge
                          className="border border-border text-[10px]"
                          variant="secondary"
                        >
                          Bundle
                        </Badge>
                      ) : null}
                    </div>
                    <span className="shrink-0 text-xs font-semibold tabular-nums text-muted-foreground">
                      × {item.quantity}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </CardContent>

          <CardFooter className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-5">
            <Button
              className="border-border bg-transparent text-foreground hover:bg-accent hover:text-foreground"
              onClick={handleCheckAnother}
              size="lg"
              type="button"
              variant="outline"
            >
              <RotateCcw aria-hidden="true" className="mr-1.5 size-4" />
              Check Another Order
            </Button>

            {whatsappSupportHref ? (
              <Button asChild size="lg">
                <a
                  href={whatsappSupportHref}
                  rel="noopener noreferrer"
                  target="_blank"
                >
                  <MessageCircle
                    aria-hidden="true"
                    className="mr-1.5 size-4"
                  />
                  WhatsApp Support
                </a>
              </Button>
            ) : null}
          </CardFooter>
        </Card>
      ) : null}
    </div>
  );
}
