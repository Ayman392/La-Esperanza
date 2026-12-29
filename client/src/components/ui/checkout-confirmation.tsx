"use client";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
} from "@/components/ui/card";
import {
  buildWhatsAppOrderSupportHref,
  type PublicOrderConfirmationOrder,
} from "@/lib/checkout-api";
import { formatBdtWhole } from "@/lib/checkout-payment";
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Copy,
  MapPin,
  MessageCircle,
  PackageSearch,
  ShoppingBag,
  Wallet,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

interface CheckoutConfirmationProps {
  order: PublicOrderConfirmationOrder;
}

export function CheckoutConfirmation({ order }: CheckoutConfirmationProps) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    headingRef.current?.focus();
    return () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const isPendingVerification =
    order.payment.status === "PENDING_VERIFICATION";
  const statusLabel = isPendingVerification
    ? "New — Pending verification"
    : "New — Cash on Delivery";

  const providerLabel =
    order.payment.walletProvider === "BKASH"
      ? "bKash"
      : order.payment.walletProvider === "NAGAD"
        ? "Nagad"
        : "Cash on Delivery";
  const txLabel = order.payment.walletProvider === "BKASH" ? "TrxID" : "TxnID";

  const whatsappSupportHref = buildWhatsAppOrderSupportHref(
    process.env.NEXT_PUBLIC_WHATSAPP_URL,
    order.orderNumber,
  );

  async function handleCopyOrderNumber() {
    try {
      await navigator.clipboard.writeText(order.orderNumber);
      setCopied(true);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="le-checkout mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 pt-24 pb-12 sm:px-6 sm:pt-28">
      <Card className="flex flex-col gap-6">
        <CardHeader className="flex flex-col gap-4 border-b border-border pb-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="le-checkout-summary-box mt-0.5 flex size-11 shrink-0 items-center justify-center rounded-full border border-primary/50">
                <CheckCircle2
                  aria-hidden="true"
                  className="size-6 text-primary"
                />
              </div>
              <div className="flex flex-col gap-1">
                <h1
                  className="font-serif text-3xl font-bold tracking-tight text-foreground outline-none sm:text-4xl"
                  ref={headingRef}
                  tabIndex={-1}
                >
                  Order Received
                </h1>
                <p className="text-sm text-muted-foreground">
                  {isPendingVerification
                    ? "Thank you for your order. Our team will verify your payment shortly and confirm dispatch."
                    : "Thank you for your order. We will confirm your delivery shortly."}
                </p>
              </div>
            </div>
            <Badge
              className="border border-primary/40 bg-secondary px-3 py-1 text-xs font-medium text-foreground"
              variant="secondary"
            >
              {statusLabel}
            </Badge>
          </div>

          <div className="le-checkout-summary-box flex flex-col gap-3 rounded-lg border p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-col gap-0.5">
              <span className="text-xs tracking-wider text-muted-foreground uppercase">
                Order Number
              </span>
              <span className="font-mono text-xl font-bold tracking-wide text-primary">
                {order.orderNumber}
              </span>
            </div>
            <Button
              className="border-border bg-transparent text-foreground hover:bg-accent hover:text-foreground"
              onClick={handleCopyOrderNumber}
              size="sm"
              type="button"
              variant="outline"
            >
              {copied ? (
                <Check aria-hidden="true" className="mr-1.5 size-4 text-primary" />
              ) : (
                <Copy aria-hidden="true" className="mr-1.5 size-4" />
              )}
              {copied ? "Copied" : "Copy Order Number"}
            </Button>
          </div>
        </CardHeader>

        <CardContent className="flex flex-col gap-6">
          {/* Items & Server-Computed Pricing */}
          <div className="flex flex-col gap-3">
            <h2 className="flex items-center gap-2 font-serif text-xl font-semibold text-foreground">
              <ShoppingBag aria-hidden="true" className="size-4 text-primary" />
              Order Summary
            </h2>

            <div className="le-checkout-summary-box flex flex-col gap-3 rounded-lg border p-4">
              {order.bundles.map((bundle, idx) => (
                <div
                  className="flex flex-col gap-1 border-b border-border pb-3 last:border-b-0 last:pb-0"
                  key={`${bundle.bundleType}-${idx}`}
                >
                  <div className="flex items-baseline justify-between gap-4 text-sm">
                    <span className="font-medium text-foreground">
                      {bundle.bundleTitle}
                    </span>
                    <span className="font-semibold tabular-nums text-foreground">
                      {formatBdtWhole(bundle.bundlePriceBdt)}
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {bundle.items
                      .map(
                        (item) =>
                          `${item.productName} (${item.sizeLabel}) × ${item.quantity}`,
                      )
                      .join(" · ")}
                  </p>
                </div>
              ))}

              {order.items.map((item, idx) => (
                <div
                  className="flex items-baseline justify-between gap-4 text-sm"
                  key={`${item.productName}-${item.sizeLabel}-${item.itemType}-${idx}`}
                >
                  <div className="min-w-0">
                    <span className="font-medium text-foreground">
                      {item.productName}
                    </span>{" "}
                    <span className="text-xs text-muted-foreground">
                      ({item.sizeLabel} × {item.quantity})
                    </span>
                    {item.itemType === "FREE_TESTER" ? (
                      <Badge
                        className="ml-2 border border-primary/40 text-[10px]"
                        variant="secondary"
                      >
                        Free Tester
                      </Badge>
                    ) : null}
                  </div>
                  <span className="shrink-0 font-semibold tabular-nums text-foreground">
                    {item.itemType === "FREE_TESTER"
                      ? "Free"
                      : formatBdtWhole(item.lineTotalBdt)}
                  </span>
                </div>
              ))}

              <div className="mt-1 flex flex-col gap-1.5 border-t border-border pt-3 text-sm">
                <div className="flex justify-between text-muted-foreground">
                  <span>Subtotal</span>
                  <span className="tabular-nums text-foreground">
                    {formatBdtWhole(order.pricing.itemsSubtotalBdt)}
                  </span>
                </div>
                {order.pricing.discountBdt > 0 ? (
                  <div className="flex justify-between text-primary">
                    <span>Discount</span>
                    <span className="tabular-nums">
                      -{formatBdtWhole(order.pricing.discountBdt)}
                    </span>
                  </div>
                ) : null}
                <div className="flex justify-between text-muted-foreground">
                  <span>
                    Delivery (
                    {order.deliveryArea === "INSIDE_DHAKA"
                      ? "Inside Dhaka"
                      : "Outside Dhaka"}
                    )
                  </span>
                  <span className="tabular-nums text-foreground">
                    {formatBdtWhole(order.pricing.deliveryChargeBdt)}
                  </span>
                </div>
                <div className="flex justify-between border-t border-border pt-2 text-base font-semibold text-foreground">
                  <span>Total</span>
                  <span className="tabular-nums text-primary">
                    {formatBdtWhole(order.pricing.totalBdt)}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Delivery Address & Payment Summary */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="flex flex-col gap-2">
              <h2 className="flex items-center gap-2 font-serif text-xl font-semibold text-foreground">
                <MapPin aria-hidden="true" className="size-4 text-primary" />
                Delivery Details
              </h2>
              <div className="le-checkout-summary-box flex flex-1 flex-col gap-1 rounded-lg border p-4 text-sm">
                <p className="font-medium text-foreground">
                  {order.shipping.name}
                </p>
                <p className="font-mono text-xs text-muted-foreground">
                  {order.shipping.phone}
                </p>
                <p className="text-muted-foreground">
                  {order.shipping.address}
                </p>
                <p className="pt-1 text-xs font-medium text-primary">
                  {order.deliveryArea === "INSIDE_DHAKA"
                    ? "Inside Dhaka Delivery"
                    : "Outside Dhaka Delivery"}
                </p>
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <h2 className="flex items-center gap-2 font-serif text-xl font-semibold text-foreground">
                <Wallet aria-hidden="true" className="size-4 text-primary" />
                Payment Summary
              </h2>
              <div className="le-checkout-summary-box flex flex-1 flex-col gap-1.5 rounded-lg border p-4 text-sm">
                <p className="font-medium text-foreground">
                  {providerLabel}
                  {order.payment.timing === "ADVANCE_DELIVERY"
                    ? " (Delivery Advance)"
                    : order.payment.timing === "FULL"
                      ? " (Full Payment)"
                      : ""}
                </p>
                {order.payment.senderNumber ? (
                  <p className="text-xs text-muted-foreground">
                    Sender:{" "}
                    <span className="font-mono text-foreground">
                      {order.payment.senderNumber}
                    </span>
                  </p>
                ) : null}
                {order.payment.transactionId ? (
                  <p className="text-xs text-muted-foreground">
                    {txLabel}:{" "}
                    <span className="font-mono uppercase text-foreground">
                      {order.payment.transactionId}
                    </span>
                  </p>
                ) : null}
                {order.pricing.amountDueNowBdt > 0 ? (
                  <p className="text-xs text-muted-foreground">
                    Submitted now:{" "}
                    <span className="font-medium tabular-nums text-foreground">
                      {formatBdtWhole(order.pricing.amountDueNowBdt)}
                    </span>
                  </p>
                ) : null}
                {order.pricing.amountOnDeliveryBdt > 0 ? (
                  <p className="text-xs text-muted-foreground">
                    Due on delivery:{" "}
                    <span className="font-medium tabular-nums text-foreground">
                      {formatBdtWhole(order.pricing.amountOnDeliveryBdt)}
                    </span>
                  </p>
                ) : null}
              </div>
            </div>
          </div>
        </CardContent>

        <CardFooter className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-5">
          <Button
            asChild
            className="border-border bg-transparent text-foreground hover:bg-accent hover:text-foreground"
            size="lg"
            variant="outline"
          >
            <Link href="/#collection">
              <ArrowLeft aria-hidden="true" className="mr-1.5 size-4" />
              Back to Shop
            </Link>
          </Button>

          <div className="flex flex-wrap items-center gap-3">
            <Button
              asChild
              className="border-border bg-transparent text-foreground hover:bg-accent hover:text-foreground"
              size="lg"
              variant="outline"
            >
              <Link
                href={`/track?order=${encodeURIComponent(order.orderNumber)}`}
              >
                <PackageSearch aria-hidden="true" className="mr-1.5 size-4" />
                Track Order
              </Link>
            </Button>

            {whatsappSupportHref ? (
              <Button asChild size="lg">
                <a
                  href={whatsappSupportHref}
                  rel="noopener noreferrer"
                  target="_blank"
                >
                  <MessageCircle aria-hidden="true" className="mr-1.5 size-4" />
                  WhatsApp Support
                </a>
              </Button>
            ) : null}
          </div>
        </CardFooter>
      </Card>
    </div>
  );
}
