"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import {
  AlertCircle,
  Banknote,
  Check,
  ChevronLeft,
  Clock,
  Copy,
  Hash,
  MessageCircle,
  Phone,
  ShieldCheck,
  Smartphone,
} from "lucide-react";
import { cn } from "@/lib/utils";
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
import {
  formatBdtWhole,
  getPaymentBreakdown,
  normalizeBdPhone,
  normalizeTransactionId,
  validatePaymentStep,
  type CheckoutPaymentState,
  type PaymentAccounts,
  type PaymentMethodId,
  type WalletAccountType,
  type WalletProvider,
} from "@/lib/checkout-payment";

export type PaymentServerError = {
  message: string;
  field?: "transactionId" | "senderNumber";
};

type CheckoutPaymentStepProps = {
  value: CheckoutPaymentState;
  onChange: (next: CheckoutPaymentState) => void;
  subtotalBdt: number;
  deliveryFeeBdt: number;
  isOutsideDhaka: boolean;
  requireAdvanceOutsideDhaka: boolean;
  accounts: PaymentAccounts;
  serverError?: PaymentServerError | null;
  onClearServerError?: () => void;
  onBack: () => void;
  onContinue: () => void;
};

function getDefaultInstruction(accountType: WalletAccountType) {
  if (accountType === "Merchant") return "Payment";
  if (accountType === "Agent") return "Cash Out";
  return "Send Money";
}

const PAYMENT_LOGO_META: Record<
  PaymentMethodId,
  { src: string; rounded: boolean }
> = {
  BKASH: { src: "/images/payments/bkash.png", rounded: true },
  NAGAD: { src: "/images/payments/nagad.png", rounded: false },
  COD: { src: "/images/payments/taka.png", rounded: false },
};

function PaymentMethodLogo({
  method,
  size,
}: {
  method: PaymentMethodId;
  size: 16 | 20;
}) {
  const { src, rounded } = PAYMENT_LOGO_META[method];
  return (
    <Image
      alt=""
      aria-hidden="true"
      className={cn(
        "shrink-0 object-contain",
        size === 20 ? "size-5" : "size-4",
        rounded && "rounded-full",
      )}
      height={size}
      src={src}
      width={size}
    />
  );
}

function resolveSafeSupportUrl(raw: string | undefined): string | null {
  const trimmed = raw?.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:") return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function CheckoutPaymentStep({
  value,
  onChange,
  subtotalBdt,
  deliveryFeeBdt,
  isOutsideDhaka,
  requireAdvanceOutsideDhaka,
  accounts,
  serverError = null,
  onClearServerError,
  onBack,
  onContinue,
}: CheckoutPaymentStepProps) {
  const [submitted, setSubmitted] = useState(false);
  const [touched, setTouched] = useState<{
    senderNumber?: boolean;
    transactionId?: boolean;
  }>({});
  const [copiedField, setCopiedField] = useState<"number" | "amount" | null>(
    null,
  );
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const { valid, errors, breakdown } = validatePaymentStep({
    state: value,
    subtotalBdt,
    deliveryFeeBdt,
    isOutsideDhaka,
    requireAdvanceOutsideDhaka,
    accounts,
  });

  const totalBdt =
    Math.max(0, Math.round(subtotalBdt)) +
    Math.max(0, Math.round(deliveryFeeBdt));
  const deliveryWhole = Math.max(0, Math.round(deliveryFeeBdt));
  const noWalletsConfigured = !accounts.bkash && !accounts.nagad;
  const outsideDhakaAdvanceUnavailable =
    isOutsideDhaka &&
    requireAdvanceOutsideDhaka &&
    deliveryWhole > 0 &&
    noWalletsConfigured;
  const whatsappSupportUrl = resolveSafeSupportUrl(
    process.env.NEXT_PUBLIC_WHATSAPP_URL,
  );
  const advanceRequiredForCod =
    isOutsideDhaka && requireAdvanceOutsideDhaka && deliveryWhole > 0;

  const activeWallet =
    breakdown.walletProvider === "BKASH"
      ? accounts.bkash
      : breakdown.walletProvider === "NAGAD"
        ? accounts.nagad
        : undefined;

  const providerLabel =
    breakdown.walletProvider === "BKASH" ? "bKash" : "Nagad";
  const txLabel = breakdown.walletProvider === "BKASH" ? "TrxID" : "TxnID";
  const txPlaceholder =
    breakdown.walletProvider === "BKASH"
      ? "e.g. BL72X9K4MQ"
      : "e.g. 72X9K4MQ1A";

  const senderServerError =
    serverError?.field === "senderNumber" ? serverError.message : undefined;
  const txServerError =
    serverError?.field === "transactionId" ? serverError.message : undefined;

  const senderErrorMessage =
    senderServerError ??
    (submitted || touched.senderNumber ? errors.senderNumber : undefined);
  const txErrorMessage =
    txServerError ??
    (submitted || touched.transactionId ? errors.transactionId : undefined);

  const showSenderError = Boolean(senderErrorMessage);
  const showTxError = Boolean(txErrorMessage);

  const methodOptions: {
    id: PaymentMethodId;
    title: string;
    subtitle: string;
  }[] = [
    {
      id: "BKASH",
      title: "bKash",
      subtitle: "Send Money / Payment + TrxID",
    },
    {
      id: "NAGAD",
      title: "Nagad",
      subtitle: "Send Money / Payment + TxnID",
    },
    {
      id: "COD",
      title: "Cash on Delivery",
      subtitle: advanceRequiredForCod
        ? `${formatBdtWhole(deliveryWhole)} advance required`
        : "Pay when your parcel arrives",
    },
  ];

  async function handleCopy(field: "number" | "amount", text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(field);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopiedField(null), 1800);
    } catch {
      setCopiedField(null);
    }
  }

  function selectMethod(method: PaymentMethodId) {
    onClearServerError?.();
    onChange({ ...value, method });
  }

  function selectAdvanceProvider(provider: WalletProvider) {
    onClearServerError?.();
    onChange({ ...value, advanceProvider: provider });
  }

  function handleContinue() {
    setSubmitted(true);
    if (valid) {
      onContinue();
    }
  }

  return (
    <Card className="flex flex-col gap-6 border-[var(--brand-rose-gold)]/25 bg-[var(--co-card)] text-[var(--brand-ivory)]">
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 font-serif text-2xl font-medium tracking-tight text-[var(--brand-ivory)]">
            <Smartphone
              aria-hidden="true"
              className="h-5 w-5 text-[var(--brand-rose-gold)]"
            />
            Payment Information
          </h2>
          <Badge
            className="border border-[var(--brand-rose-gold)]/30 bg-[var(--co-surface)] font-normal text-[var(--brand-ivory)]/90"
            variant="secondary"
          >
            <Clock
              aria-hidden="true"
              className="mr-1 h-3 w-3 text-[var(--brand-rose-gold)]"
            />
            Manual verification
          </Badge>
        </div>
      </CardHeader>

      <CardContent className="flex flex-col gap-6">
        {serverError ? (
          <div
            className="le-checkout-error-banner flex items-start gap-2.5 rounded-lg border p-3.5 text-sm"
            role="alert"
          >
            <AlertCircle
              aria-hidden="true"
              className="mt-0.5 h-4 w-4 shrink-0 text-[var(--co-error)]"
            />
            <span>{serverError.message}</span>
          </div>
        ) : null}

        {/* Payment Method Grid */}
        <div className="flex flex-col gap-3">
          <Label className="text-sm font-medium text-[var(--brand-ivory)]">
            Choose Payment Method
          </Label>
          <div
            aria-label="Payment method"
            className="grid grid-cols-1 gap-3 sm:grid-cols-3"
            role="radiogroup"
          >
            {methodOptions.map(({ id, title, subtitle }) => {
              const selected = value.method === id;
              return (
                <button
                  aria-checked={selected}
                  className={cn(
                    "flex items-start gap-3 rounded-lg border p-4 text-left transition-colors focus-visible:ring-2 focus-visible:ring-[var(--brand-rose-gold)] focus-visible:outline-none",
                    selected
                      ? "border-[var(--brand-rose-gold)] bg-[var(--brand-rose-gold)]/10"
                      : "border-[var(--brand-rose-gold)]/20 bg-[var(--co-surface)] hover:border-[var(--brand-rose-gold)]/55",
                  )}
                  key={id}
                  onClick={() => selectMethod(id)}
                  role="radio"
                  type="button"
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      "mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-2",
                      selected
                        ? "border-[var(--brand-rose-gold)] bg-[var(--brand-rose-gold)]"
                        : "border-[var(--co-muted)]/60",
                    )}
                  >
                    {selected ? (
                      <span className="h-1.5 w-1.5 rounded-full bg-[var(--shop-brown)]" />
                    ) : null}
                  </span>
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="flex items-center gap-1.5 text-sm font-medium text-[var(--brand-ivory)]">
                      <PaymentMethodLogo method={id} size={20} />
                      {title}
                    </span>
                    <span className="text-xs text-[var(--co-muted)]">
                      {subtitle}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* bKash / Nagad timing choice: Full payment vs Delivery advance */}
        {(value.method === "BKASH" || value.method === "NAGAD") &&
        deliveryWhole > 0 ? (
          <div className="flex flex-col gap-2.5 border-t border-[var(--brand-rose-gold)]/15 pt-5">
            <Label className="text-sm font-medium text-[var(--brand-ivory)]">
              Amount to pay now
            </Label>
            <div
              aria-label="Amount to pay now"
              className="grid grid-cols-1 gap-3 sm:grid-cols-2"
              role="radiogroup"
            >
              <button
                aria-checked={value.mfsTiming === "FULL"}
                className={cn(
                  "flex items-center justify-between gap-2 rounded-lg border px-4 py-3 text-left text-sm transition-colors focus-visible:ring-2 focus-visible:ring-[var(--brand-rose-gold)] focus-visible:outline-none",
                  value.mfsTiming === "FULL"
                    ? "border-[var(--brand-rose-gold)] bg-[var(--brand-rose-gold)]/10 text-[var(--brand-ivory)]"
                    : "border-[var(--brand-rose-gold)]/20 bg-[var(--co-surface)] text-[var(--co-muted)] hover:border-[var(--brand-rose-gold)]/55",
                )}
                onClick={() => {
                  onClearServerError?.();
                  onChange({ ...value, mfsTiming: "FULL" });
                }}
                role="radio"
                type="button"
              >
                <span>Full order total</span>
                <span className="font-semibold tabular-nums text-[var(--brand-ivory)]">
                  {formatBdtWhole(totalBdt)}
                </span>
              </button>
              <button
                aria-checked={value.mfsTiming === "ADVANCE_DELIVERY"}
                className={cn(
                  "flex items-center justify-between gap-2 rounded-lg border px-4 py-3 text-left text-sm transition-colors focus-visible:ring-2 focus-visible:ring-[var(--brand-rose-gold)] focus-visible:outline-none",
                  value.mfsTiming === "ADVANCE_DELIVERY"
                    ? "border-[var(--brand-rose-gold)] bg-[var(--brand-rose-gold)]/10 text-[var(--brand-ivory)]"
                    : "border-[var(--brand-rose-gold)]/20 bg-[var(--co-surface)] text-[var(--co-muted)] hover:border-[var(--brand-rose-gold)]/55",
                )}
                onClick={() => {
                  onClearServerError?.();
                  onChange({ ...value, mfsTiming: "ADVANCE_DELIVERY" });
                }}
                role="radio"
                type="button"
              >
                <span>Delivery charge only</span>
                <span className="font-semibold tabular-nums text-[var(--brand-ivory)]">
                  {formatBdtWhole(deliveryWhole)}
                </span>
              </button>
            </div>
          </div>
        ) : null}

        {/* Outside Dhaka advance wallet picker when COD is selected */}
        {value.method === "COD" && advanceRequiredForCod ? (
          <div className="flex flex-col gap-3 rounded-lg border border-[var(--brand-rose-gold)]/35 bg-[var(--co-surface)] p-4">
            <div className="flex items-start gap-2.5">
              <AlertCircle
                aria-hidden="true"
                className="mt-0.5 h-4 w-4 shrink-0 text-[var(--brand-rose-gold)]"
              />
              <p className="text-sm text-[var(--brand-ivory)]/90">
                Outside Dhaka deliveries require paying the{" "}
                <strong className="font-semibold text-[var(--brand-ivory)]">
                  {formatBdtWhole(deliveryWhole)}
                </strong>{" "}
                delivery charge in advance. Pay the remaining{" "}
                <strong className="font-semibold text-[var(--brand-ivory)]">
                  {formatBdtWhole(breakdown.amountOnDeliveryBdt)}
                </strong>{" "}
                cash on delivery.
              </p>
            </div>
            <div
              aria-label="Advance delivery payment wallet"
              className="flex flex-wrap gap-2"
              role="radiogroup"
            >
              {(["BKASH", "NAGAD"] as const).map((provider) => {
                const selected = value.advanceProvider === provider;
                return (
                  <button
                    aria-checked={selected}
                    className={cn(
                      "inline-flex items-center gap-2 rounded-lg border px-4 py-2 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:ring-[var(--brand-rose-gold)] focus-visible:outline-none",
                      selected
                        ? "border-[var(--brand-rose-gold)] bg-[var(--brand-rose-gold)] text-[var(--shop-brown)]"
                        : "border-[var(--brand-rose-gold)]/30 bg-transparent text-[var(--brand-ivory)] hover:border-[var(--brand-rose-gold)]",
                    )}
                    key={provider}
                    onClick={() => selectAdvanceProvider(provider)}
                    role="radio"
                    type="button"
                  >
                    <PaymentMethodLogo method={provider} size={16} />
                    <span>
                      Advance via {provider === "BKASH" ? "bKash" : "Nagad"}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}

        {/* Standard COD (no advance required) */}
        {!breakdown.requiresWalletTransfer ? (
          <div className="rounded-lg border border-[var(--brand-rose-gold)]/25 bg-[var(--co-surface)] p-4">
            <div className="flex items-start gap-3">
              <Banknote
                aria-hidden="true"
                className="mt-0.5 h-5 w-5 shrink-0 text-[var(--brand-rose-gold)]"
              />
              <div className="flex flex-col gap-1 text-sm">
                <h3 className="font-medium text-[var(--brand-ivory)]">
                  Cash on Delivery selected
                </h3>
                <p className="text-[var(--co-muted)]">
                  Pay{" "}
                  <strong className="font-semibold text-[var(--brand-ivory)]">
                    {formatBdtWhole(breakdown.amountOnDeliveryBdt)}
                  </strong>{" "}
                  in cash when your order is delivered. No advance payment is
                  required for this area.
                </p>
              </div>
            </div>
          </div>
        ) : null}

        {/* bKash / Nagad Transfer Instructions + Sender Number + TrxID */}
        {breakdown.requiresWalletTransfer && breakdown.walletProvider ? (
          <div className="flex flex-col gap-5 border-t border-[var(--brand-rose-gold)]/15 pt-5">
            {outsideDhakaAdvanceUnavailable ? (
              <div
                className="flex flex-col gap-3 rounded-lg border border-[var(--co-error)]/60 bg-[var(--co-error)]/10 p-4 text-sm text-[var(--co-error)]"
                role="alert"
              >
                <div className="flex items-start gap-2.5">
                  <AlertCircle
                    aria-hidden="true"
                    className="mt-0.5 h-4 w-4 shrink-0"
                  />
                  <span>
                    Online advance payment is temporarily unavailable — please
                    contact support to complete an Outside Dhaka order.
                  </span>
                </div>
                {whatsappSupportUrl ? (
                  <div>
                    <Button
                      asChild
                      className="border-[var(--brand-rose-gold)]/40 bg-transparent text-[var(--brand-ivory)] hover:bg-[var(--brand-rose-gold)]/15 hover:text-[var(--brand-ivory)]"
                      size="sm"
                      variant="outline"
                    >
                      <a
                        href={whatsappSupportUrl}
                        rel="noopener noreferrer"
                        target="_blank"
                      >
                        <MessageCircle
                          aria-hidden="true"
                          className="mr-1.5 h-4 w-4"
                        />
                        Contact Support on WhatsApp
                      </a>
                    </Button>
                  </div>
                ) : null}
              </div>
            ) : errors.walletConfig ? (
              <div
                className="flex items-start gap-2.5 rounded-lg border border-[var(--co-error)]/60 bg-[var(--co-error)]/10 p-4 text-sm text-[var(--co-error)]"
                role="alert"
              >
                <AlertCircle
                  aria-hidden="true"
                  className="mt-0.5 h-4 w-4 shrink-0"
                />
                <span>{errors.walletConfig}</span>
              </div>
            ) : activeWallet ? (
              <div className="flex flex-col gap-3 rounded-lg border border-[var(--brand-rose-gold)]/30 bg-[var(--co-surface)] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-medium text-[var(--brand-ivory)]">
                    {providerLabel}{" "}
                    {activeWallet.instructionLabel ??
                      getDefaultInstruction(activeWallet.accountType)}{" "}
                    ({activeWallet.accountType})
                  </span>
                  <span className="text-xs text-[var(--co-muted)]">
                    Due now:{" "}
                    <strong className="text-sm font-semibold tabular-nums text-[var(--brand-ivory)]">
                      {formatBdtWhole(breakdown.amountDueNowBdt)}
                    </strong>
                  </span>
                </div>

                <div className="flex flex-col gap-2 rounded-lg border border-[var(--brand-rose-gold)]/20 bg-[var(--co-card)] px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex flex-col">
                    <span className="text-xs text-[var(--co-muted)]">
                      {providerLabel} Number
                    </span>
                    <span className="font-mono text-base font-semibold tracking-wide text-[var(--brand-ivory)]">
                      {activeWallet.number}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      className="border-[var(--brand-rose-gold)]/35 bg-transparent text-[var(--brand-ivory)] hover:bg-[var(--brand-rose-gold)]/15 hover:text-[var(--brand-ivory)]"
                      onClick={() => handleCopy("number", activeWallet.number)}
                      size="sm"
                      type="button"
                      variant="outline"
                    >
                      {copiedField === "number" ? (
                        <Check
                          aria-hidden="true"
                          className="mr-1.5 h-3.5 w-3.5 text-[var(--brand-rose-gold)]"
                        />
                      ) : (
                        <Copy aria-hidden="true" className="mr-1.5 h-3.5 w-3.5" />
                      )}
                      {copiedField === "number" ? "Copied" : "Copy number"}
                    </Button>
                    <Button
                      className="border-[var(--brand-rose-gold)]/35 bg-transparent text-[var(--brand-ivory)] hover:bg-[var(--brand-rose-gold)]/15 hover:text-[var(--brand-ivory)]"
                      onClick={() =>
                        handleCopy("amount", String(breakdown.amountDueNowBdt))
                      }
                      size="sm"
                      type="button"
                      variant="outline"
                    >
                      {copiedField === "amount" ? (
                        <Check
                          aria-hidden="true"
                          className="mr-1.5 h-3.5 w-3.5 text-[var(--brand-rose-gold)]"
                        />
                      ) : (
                        <Copy aria-hidden="true" className="mr-1.5 h-3.5 w-3.5" />
                      )}
                      {copiedField === "amount"
                        ? "Copied"
                        : `Copy ${formatBdtWhole(breakdown.amountDueNowBdt)}`}
                    </Button>
                  </div>
                </div>

                <ol className="list-decimal space-y-1 pl-5 text-xs leading-relaxed text-[var(--co-muted)]">
                  <li>
                    Open your {providerLabel} app and select{" "}
                    <span className="text-[var(--brand-ivory)]">
                      {activeWallet.instructionLabel ??
                        getDefaultInstruction(activeWallet.accountType)}
                    </span>
                    .
                  </li>
                  <li>
                    Send exactly{" "}
                    <span className="text-[var(--brand-ivory)]">
                      {formatBdtWhole(breakdown.amountDueNowBdt)}
                    </span>{" "}
                    to the number above.
                  </li>
                  <li>
                    Enter the sender number and {txLabel} below so we can verify
                    your payment.
                  </li>
                </ol>
              </div>
            ) : null}

            {!errors.walletConfig && !outsideDhakaAdvanceUnavailable ? (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {/* Sender Number */}
              <div className="flex flex-col gap-2">
                <Label
                  className="text-[var(--brand-ivory)]"
                  htmlFor="payment-sender-number"
                >
                  Sender {providerLabel} Number *
                </Label>
                <div className="relative">
                  <Phone
                    aria-hidden="true"
                    className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--co-muted)]"
                  />
                  <Input
                    aria-describedby={
                      showSenderError ? "payment-sender-error" : undefined
                    }
                    aria-invalid={showSenderError}
                    autoComplete="tel"
                    className="le-checkout-input checkout-input h-11 border-[var(--brand-rose-gold)]/25 bg-[var(--co-surface)] pl-10 text-[var(--brand-ivory)] placeholder:text-[var(--co-placeholder)] focus-visible:border-[var(--brand-rose-gold)] focus-visible:ring-[var(--brand-rose-gold)]/40"
                    id="payment-sender-number"
                    inputMode="tel"
                    onBlur={() => {
                      setTouched((prev) => ({ ...prev, senderNumber: true }));
                      const normalized = normalizeBdPhone(value.senderNumber);
                      if (normalized) {
                        onChange({ ...value, senderNumber: normalized });
                      }
                    }}
                    onChange={(e) => {
                      if (serverError?.field === "senderNumber") {
                        onClearServerError?.();
                      }
                      onChange({ ...value, senderNumber: e.target.value });
                    }}
                    placeholder="01712-345678"
                    type="tel"
                    value={value.senderNumber}
                  />
                </div>
                {showSenderError ? (
                  <p
                    className="text-xs text-[var(--co-error)]"
                    id="payment-sender-error"
                    role="alert"
                  >
                    {senderErrorMessage}
                  </p>
                ) : null}
              </div>

              {/* Transaction ID */}
              <div className="flex flex-col gap-2">
                <Label
                  className="text-[var(--brand-ivory)]"
                  htmlFor="payment-transaction-id"
                >
                  {providerLabel} {txLabel} *
                </Label>
                <div className="relative">
                  <Hash
                    aria-hidden="true"
                    className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--co-muted)]"
                  />
                  <Input
                    aria-describedby={
                      showTxError ? "payment-trx-error" : undefined
                    }
                    aria-invalid={showTxError}
                    autoCapitalize="characters"
                    autoComplete="off"
                    autoCorrect="off"
                    className="le-checkout-input checkout-input h-11 border-[var(--brand-rose-gold)]/25 bg-[var(--co-surface)] pl-10 font-mono tracking-wider text-[var(--brand-ivory)] uppercase placeholder:font-sans placeholder:tracking-normal placeholder:text-[var(--co-placeholder)] placeholder:normal-case focus-visible:border-[var(--brand-rose-gold)] focus-visible:ring-[var(--brand-rose-gold)]/40"
                    id="payment-transaction-id"
                    maxLength={24}
                    onBlur={() => {
                      setTouched((prev) => ({ ...prev, transactionId: true }));
                      if (value.transactionId.trim()) {
                        onChange({
                          ...value,
                          transactionId: normalizeTransactionId(
                            value.transactionId,
                          ),
                        });
                      }
                    }}
                    onChange={(e) => {
                      if (serverError?.field === "transactionId") {
                        onClearServerError?.();
                      }
                      onChange({ ...value, transactionId: e.target.value });
                    }}
                    placeholder={txPlaceholder}
                    spellCheck={false}
                    type="text"
                    value={value.transactionId}
                  />
                </div>
                {showTxError ? (
                  <p
                    className="text-xs text-[var(--co-error)]"
                    id="payment-trx-error"
                    role="alert"
                  >
                    {txErrorMessage}
                  </p>
                ) : null}
              </div>
            </div>
            ) : null}

            <div className="flex items-start gap-2.5 text-xs text-[var(--co-muted)]">
              <ShieldCheck
                aria-hidden="true"
                className="mt-0.5 h-4 w-4 shrink-0 text-[var(--brand-rose-gold)]"
              />
              <span>
                Our team verifies each {txLabel} manually before confirming
                dispatch. Duplicate transaction IDs are rejected automatically.
                {breakdown.amountOnDeliveryBdt > 0 ? (
                  <>
                    {" "}
                    Remaining balance on delivery:{" "}
                    <strong className="font-medium tabular-nums text-[var(--brand-ivory)]">
                      {formatBdtWhole(breakdown.amountOnDeliveryBdt)}
                    </strong>
                    .
                  </>
                ) : null}
              </span>
            </div>
          </div>
        ) : null}
      </CardContent>

      <CardFooter className="flex items-center justify-between gap-3 border-t border-[var(--brand-rose-gold)]/15 pt-5">
        <Button
          className="border-[var(--brand-rose-gold)]/35 bg-transparent text-[var(--brand-ivory)] hover:bg-[var(--brand-rose-gold)]/15 hover:text-[var(--brand-ivory)]"
          onClick={onBack}
          size="lg"
          type="button"
          variant="outline"
        >
          <ChevronLeft aria-hidden="true" className="mr-1.5 h-4 w-4" />
          Back
        </Button>
        <Button
          className="bg-[var(--brand-rose-gold)] font-medium text-[var(--shop-brown)] hover:bg-[var(--brand-rose-gold)]/90"
          onClick={handleContinue}
          size="lg"
          type="button"
        >
          Review Order
        </Button>
      </CardFooter>
    </Card>
  );
}

/**
 * Compact Step 3 payment summary block to display inside "Review Your Order".
 */
export function CheckoutPaymentReview({
  state,
  subtotalBdt,
  deliveryFeeBdt,
  isOutsideDhaka,
  requireAdvanceOutsideDhaka,
}: {
  state: CheckoutPaymentState;
  subtotalBdt: number;
  deliveryFeeBdt: number;
  isOutsideDhaka: boolean;
  requireAdvanceOutsideDhaka: boolean;
}) {
  const breakdown = getPaymentBreakdown({
    state,
    subtotalBdt,
    deliveryFeeBdt,
    isOutsideDhaka,
    requireAdvanceOutsideDhaka,
  });

  if (!breakdown.requiresWalletTransfer || !breakdown.walletProvider) {
    return (
      <div className="flex flex-col gap-1 rounded-lg border border-[var(--brand-rose-gold)]/20 bg-[var(--co-surface)] p-3.5 text-sm text-[var(--brand-ivory)]">
        <p className="font-medium">Cash on Delivery</p>
        <p className="text-[var(--co-muted)]">
          Pay {formatBdtWhole(breakdown.amountOnDeliveryBdt)} on delivery
        </p>
      </div>
    );
  }

  const providerLabel =
    breakdown.walletProvider === "BKASH" ? "bKash" : "Nagad";
  const txLabel = breakdown.walletProvider === "BKASH" ? "TrxID" : "TxnID";

  return (
    <div className="flex flex-col gap-2 rounded-lg border border-[var(--brand-rose-gold)]/25 bg-[var(--co-surface)] p-3.5 text-sm text-[var(--brand-ivory)]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium">
          {providerLabel}{" "}
          {breakdown.timing === "ADVANCE_DELIVERY"
            ? "(Delivery Charge Advance)"
            : "(Full Payment)"}
        </span>
        <Badge
          className="border border-[var(--brand-rose-gold)]/30 bg-[var(--co-card)] text-xs font-normal text-[var(--brand-rose-gold)]"
          variant="secondary"
        >
          Pending verification
        </Badge>
      </div>
      <div className="grid grid-cols-1 gap-1.5 text-xs text-[var(--co-muted)] sm:grid-cols-2">
        <p>
          Sender:{" "}
          <span className="font-mono text-[var(--brand-ivory)]">
            {normalizeBdPhone(state.senderNumber) ?? state.senderNumber}
          </span>
        </p>
        <p>
          {txLabel}:{" "}
          <span className="font-mono uppercase text-[var(--brand-ivory)]">
            {normalizeTransactionId(state.transactionId)}
          </span>
        </p>
        <p>
          Submitted now:{" "}
          <span className="font-medium tabular-nums text-[var(--brand-ivory)]">
            {formatBdtWhole(breakdown.amountDueNowBdt)}
          </span>
        </p>
        {breakdown.amountOnDeliveryBdt > 0 ? (
          <p>
            Cash on delivery:{" "}
            <span className="font-medium tabular-nums text-[var(--brand-ivory)]">
              {formatBdtWhole(breakdown.amountOnDeliveryBdt)}
            </span>
          </p>
        ) : null}
      </div>
    </div>
  );
}
