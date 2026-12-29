"use client";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
} from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { CheckoutBundleDialog } from "@/components/ui/checkout-bundle-dialog";
import { CheckoutConfirmation } from "@/components/ui/checkout-confirmation";
import {
  CheckoutPaymentReview,
  CheckoutPaymentStep,
  type PaymentServerError,
} from "@/components/ui/checkout-payment-step";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { useShopBag } from "@/components/shop/shop-bag-provider";
import {
  BANGLADESH_DISTRICTS,
  isValidOptionalEmail,
  normalizeBangladeshPhone,
} from "@/lib/bd-districts";
import {
  buildPublicOrderRequestPayload,
  CheckoutApiError,
  clearStoredIdempotencyRecord,
  clearStoredOrderConfirmation,
  computeCheckoutPayloadFingerprint,
  fetchLiveCheckoutSettings,
  readStoredOrderConfirmation,
  resolveIdempotencyRecord,
  submitPublicOrder,
  writeStoredOrderConfirmation,
  type CheckoutDeliveryArea,
  type CheckoutShippingInput,
  type PublicOrderConfirmationOrder,
  type StoredIdempotencyRecord,
} from "@/lib/checkout-api";
import {
  INITIAL_PAYMENT_STATE,
  type CheckoutPaymentState,
  type PaymentAccounts,
} from "@/lib/checkout-payment";
import type { PublicCheckoutPromoSettings } from "@/lib/public-checkout-settings";
import type { PublicDeliverySettings } from "@/lib/public-delivery";
import { formatBdt, type PublicProduct } from "@/lib/public-products";
import {
  computeBagPromoPreview,
  fetchLivePublicProducts,
  MAX_BAG_BUNDLES,
  MAX_BAG_ITEM_QTY,
  syncBagBundlesWithCatalog,
  syncBagWithCatalog,
  syncFreeTestersWithCatalog,
  type BagBundleType,
  type BagPromoPreview,
  type SyncedBagBundle,
  type SyncedBagItem,
  type SyncedFreeTester,
} from "@/lib/shop-bag";
import { cn } from "@/lib/utils";
import {
  AlertTriangle,
  Check,
  ChevronLeft,
  CreditCard,
  Gift,
  Loader2,
  Mail,
  MapPin,
  Minus,
  PackagePlus,
  Phone,
  Plus,
  RefreshCw,
  SendHorizontal,
  Shield,
  ShoppingBag,
  Sparkles,
  Trash2,
  Truck,
  User,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import "./checkout-block.css";

export type { CheckoutDeliveryArea };
export type CheckoutShippingForm = CheckoutShippingInput;

const MAX_CUSTOMER_NOTE_LENGTH = 300;

export interface CheckoutProps {
  deliverySettings: PublicDeliverySettings;
  accounts: PaymentAccounts;
  promoSettings: PublicCheckoutPromoSettings;
  initialBundleOpen?: BagBundleType | null;
}

interface ShippingErrors {
  firstName?: string;
  lastName?: string;
  phone?: string;
  email?: string;
  address?: string;
  district?: string;
  thana?: string;
}

function validateShippingForm(form: CheckoutShippingForm): ShippingErrors {
  const errors: ShippingErrors = {};

  if (form.firstName.trim().length < 2) {
    errors.firstName = "Enter your first name.";
  }
  if (form.lastName.trim().length < 2) {
    errors.lastName = "Enter your last name.";
  }
  if (!normalizeBangladeshPhone(form.phone)) {
    errors.phone =
      "Enter a valid Bangladesh mobile number (e.g. 01712-345678).";
  }
  if (!isValidOptionalEmail(form.email)) {
    errors.email = "Enter a valid email address or leave it blank.";
  }
  if (form.address.trim().length < 5) {
    errors.address = "Enter your house, road, and delivery address.";
  }
  if (!form.district.trim()) {
    errors.district = "Select your district.";
  }
  if (form.thana.trim().length < 2) {
    errors.thana = "Enter your area or thana.";
  }

  return errors;
}

function CheckoutSkeleton() {
  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
      <div className="flex flex-col gap-6 lg:col-span-2">
        <Card>
          <CardContent className="flex flex-col gap-4 p-6">
            <Skeleton className="h-6 w-44" />
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {Array.from({ length: 6 }).map((_, index) => (
                <div className="flex flex-col gap-2" key={index}>
                  <Skeleton className="h-4 w-24" />
                  <Skeleton className="h-11 w-full" />
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>
      <div className="flex flex-col gap-4">
        <Card>
          <CardContent className="flex flex-col gap-4 p-6">
            <Skeleton className="h-6 w-32" />
            {Array.from({ length: 4 }).map((_, index) => (
              <div className="flex justify-between" key={index}>
                <Skeleton className="h-4 w-28" />
                <Skeleton className="h-4 w-16" />
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

interface InStockTesterOption {
  variantId: string;
  productName: string;
  sizeLabel: string;
}

interface OrderSummaryCardProps {
  items: SyncedBagItem[];
  bundles: SyncedBagBundle[];
  freeTesters: SyncedFreeTester[];
  inStockTesters: InStockTesterOption[];
  promoPreview: BagPromoPreview;
  promoSettings: PublicCheckoutPromoSettings;
  subtotalBdt: number;
  deliveryBdt: number;
  deliveryArea: CheckoutDeliveryArea;
  totalBdt: number;
  disabled?: boolean;
  onUpdateQuantity: (variantId: string, nextQty: number) => void;
  onRemoveItem: (variantId: string) => void;
  onRemoveBundle: (bundleId: string) => void;
  onOpenBundleBuilder: () => void;
  onAddFreeTester: (variantId: string) => void;
  onDecrementFreeTester: (variantId: string) => void;
  onRemoveFreeTester: (variantId: string) => void;
}

function OrderSummaryCard({
  items,
  bundles,
  freeTesters,
  inStockTesters,
  promoPreview,
  promoSettings,
  subtotalBdt,
  deliveryBdt,
  deliveryArea,
  totalBdt,
  disabled = false,
  onUpdateQuantity,
  onRemoveItem,
  onRemoveBundle,
  onOpenBundleBuilder,
  onAddFreeTester,
  onDecrementFreeTester,
  onRemoveFreeTester,
}: OrderSummaryCardProps) {
  const [selectedTesterId, setSelectedTesterId] = useState<string>("");
  const activeTesterChoice =
    inStockTesters.some((t) => t.variantId === selectedTesterId)
      ? selectedTesterId
      : (inStockTesters[0]?.variantId ?? "");

  const canAddMoreFreeTesters =
    !disabled &&
    promoPreview.selectedFreeTestersCount < promoPreview.eligibleFreeTesters &&
    activeTesterChoice.length > 0;

  return (
    <Card className="flex flex-col gap-5">
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 font-serif text-xl font-semibold text-foreground">
          <ShoppingBag aria-hidden="true" className="size-4 text-primary" />
          Order Summary
        </h3>
        {bundles.length < MAX_BAG_BUNDLES ? (
          <Button
            className="h-8 border-border bg-transparent px-2.5 text-xs text-primary hover:bg-accent hover:text-primary"
            disabled={disabled}
            onClick={onOpenBundleBuilder}
            size="sm"
            type="button"
            variant="outline"
          >
            <PackagePlus aria-hidden="true" className="size-3.5" />
            Pick 3 Bundle
          </Button>
        ) : null}
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="flex flex-col gap-4">
          {/* Pick any 3 Bundles */}
          {bundles.map((bundle) => (
            <div
              className="le-checkout-summary-box flex flex-col gap-2 rounded-lg border p-3"
              key={bundle.id}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-sm font-semibold text-foreground">
                      {bundle.bundleTitle}
                    </span>
                    {bundle.savingsBdt > 0 ? (
                      <Badge
                        className="border border-primary/40 bg-secondary px-1.5 py-0 text-[10px] font-semibold text-primary"
                        variant="secondary"
                      >
                        Save {formatBdt(bundle.savingsBdt)}
                      </Badge>
                    ) : null}
                  </div>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {bundle.summaryText}
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  <span className="text-sm font-semibold tabular-nums text-foreground">
                    {bundle.inStock ? formatBdt(bundle.bundlePriceBdt) : "—"}
                  </span>
                  <button
                    aria-label={`Remove ${bundle.bundleTitle} from bag`}
                    className="inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
                    disabled={disabled}
                    onClick={() => onRemoveBundle(bundle.id)}
                    type="button"
                  >
                    <Trash2 aria-hidden="true" className="size-3.5" />
                  </button>
                </div>
              </div>

              {!bundle.inStock && bundle.unavailableReason ? (
                <p
                  className="le-checkout-error-text flex items-start gap-1.5 text-xs font-medium"
                  role="alert"
                >
                  <AlertTriangle
                    aria-hidden="true"
                    className="mt-0.5 size-3.5 shrink-0"
                  />
                  <span>{bundle.unavailableReason}</span>
                </p>
              ) : null}
            </div>
          ))}

          {/* Standard Individual Items */}
          {items.map((item) => {
            const label = `${item.productName} ${item.sizeLabel}`;
            return (
              <div className="flex flex-col gap-2" key={item.variantId}>
                <div className="flex items-start gap-3">
                  <div className="le-checkout-summary-box relative size-12 shrink-0 overflow-visible rounded-lg border">
                    {item.imageUrl ? (
                      <Image
                        alt={`${item.productName} bottle`}
                        className="rounded-lg object-cover"
                        fill
                        sizes="48px"
                        src={item.imageUrl}
                      />
                    ) : (
                      <div
                        aria-hidden="true"
                        className="flex size-full items-center justify-center rounded-lg font-serif text-sm font-semibold text-primary uppercase"
                      >
                        {item.productName.slice(0, 2)}
                      </div>
                    )}
                    <Badge className="absolute -top-1.5 -right-1.5 flex h-5 min-w-5 items-center justify-center px-1 text-[11px] font-bold tabular-nums">
                      {item.quantity}
                    </Badge>
                  </div>

                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-foreground">
                      {item.productName}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {item.sizeLabel} · {formatBdt(item.unitPriceBdt)}
                    </p>

                    <div className="mt-2 flex items-center gap-1.5">
                      <button
                        aria-label={`Decrease quantity of ${label}`}
                        className="le-checkout-option inline-flex size-7 items-center justify-center rounded-md border text-foreground transition-colors disabled:cursor-not-allowed disabled:opacity-40"
                        disabled={disabled || item.quantity <= 1 || !item.inStock}
                        onClick={() =>
                          onUpdateQuantity(item.variantId, item.quantity - 1)
                        }
                        type="button"
                      >
                        <Minus aria-hidden="true" className="size-3.5" />
                      </button>
                      <span
                        aria-live="polite"
                        className="min-w-6 text-center text-xs font-semibold tabular-nums text-foreground"
                      >
                        {item.quantity}
                      </span>
                      <button
                        aria-label={`Increase quantity of ${label}`}
                        className="le-checkout-option inline-flex size-7 items-center justify-center rounded-md border text-foreground transition-colors disabled:cursor-not-allowed disabled:opacity-40"
                        disabled={
                          disabled ||
                          item.quantity >= MAX_BAG_ITEM_QTY ||
                          !item.inStock
                        }
                        onClick={() =>
                          onUpdateQuantity(item.variantId, item.quantity + 1)
                        }
                        type="button"
                      >
                        <Plus aria-hidden="true" className="size-3.5" />
                      </button>
                      <button
                        aria-label={`Remove ${label} from bag`}
                        className="ml-1 inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
                        disabled={disabled}
                        onClick={() => onRemoveItem(item.variantId)}
                        type="button"
                      >
                        <Trash2 aria-hidden="true" className="size-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="shrink-0 text-sm font-semibold tabular-nums text-foreground">
                    {item.inStock ? formatBdt(item.lineTotalBdt) : "—"}
                  </div>
                </div>

                {!item.inStock && item.unavailableReason ? (
                  <p
                    className="le-checkout-error-text flex items-center gap-1.5 text-xs font-medium"
                    role="alert"
                  >
                    <AlertTriangle aria-hidden="true" className="size-3.5 shrink-0" />
                    <span>{item.unavailableReason}</span>
                  </p>
                ) : null}
              </div>
            );
          })}
        </div>

        {/* Standalone Tester Minimum Notice */}
        {promoPreview.standaloneTesterShortfall > 0 ? (
          <div
            className="le-checkout-error-banner flex items-start gap-2 rounded-lg border p-3 text-xs"
            role="alert"
          >
            <AlertTriangle
              aria-hidden="true"
              className="mt-0.5 size-3.5 shrink-0 text-[var(--co-error)]"
            />
            <span>
              Ordering testers on their own requires at least{" "}
              <strong>{promoSettings.minStandaloneTesters} testers</strong>. Add{" "}
              {promoPreview.standaloneTesterShortfall} more{" "}
              {promoPreview.standaloneTesterShortfall === 1
                ? "tester"
                : "testers"}{" "}
              or any perfume bottle to continue.
            </span>
          </div>
        ) : null}

        {/* Free 1.5 ml Tester Eligibility & Picker */}
        {promoSettings.freeTesterOn3x15mlEnabled &&
        promoPreview.eligibleFreeTesters > 0 ? (
          <div className="le-checkout-summary-box flex flex-col gap-3 rounded-lg border border-primary/45 p-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                <Gift aria-hidden="true" className="size-3.5 text-primary" />
                Free 1.5 ml{" "}
                {promoPreview.eligibleFreeTesters === 1 ? "Tester" : "Testers"}
              </span>
              <span className="text-xs font-medium tabular-nums text-primary">
                {promoPreview.selectedFreeTestersCount} /{" "}
                {promoPreview.eligibleFreeTesters} chosen
              </span>
            </div>

            {freeTesters.length > 0 ? (
              <div className="flex flex-col gap-2">
                {freeTesters.map((tester) => (
                  <div
                    className="flex flex-col gap-1"
                    key={tester.variantId}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="truncate font-medium text-foreground">
                        {tester.productName} ({tester.sizeLabel})
                      </span>
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          aria-label={`Remove one free ${tester.productName} tester`}
                          className="le-checkout-option inline-flex size-6 items-center justify-center rounded border text-foreground disabled:opacity-40"
                          disabled={disabled}
                          onClick={() =>
                            onDecrementFreeTester(tester.variantId)
                          }
                          type="button"
                        >
                          <Minus aria-hidden="true" className="size-3" />
                        </button>
                        <span className="min-w-4 text-center font-semibold tabular-nums">
                          {tester.quantity}
                        </span>
                        <button
                          aria-label={`Add one more free ${tester.productName} tester`}
                          className="le-checkout-option inline-flex size-6 items-center justify-center rounded border text-foreground disabled:opacity-40"
                          disabled={
                            disabled ||
                            !tester.inStock ||
                            promoPreview.selectedFreeTestersCount >=
                              promoPreview.eligibleFreeTesters
                          }
                          onClick={() => onAddFreeTester(tester.variantId)}
                          type="button"
                        >
                          <Plus aria-hidden="true" className="size-3" />
                        </button>
                        <button
                          aria-label={`Delete free ${tester.productName} tester`}
                          className="ml-0.5 inline-flex size-6 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-40"
                          disabled={disabled}
                          onClick={() => onRemoveFreeTester(tester.variantId)}
                          type="button"
                        >
                          <Trash2 aria-hidden="true" className="size-3" />
                        </button>
                      </div>
                    </div>
                    {!tester.inStock && tester.unavailableReason ? (
                      <p
                        className="le-checkout-error-text text-[11px] font-medium"
                        role="alert"
                      >
                        {tester.unavailableReason}
                      </p>
                    ) : null}
                  </div>
                ))}
              </div>
            ) : null}

            {inStockTesters.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                Free 1.5 ml testers are currently out of stock — you can still
                complete your order.
              </p>
            ) : promoPreview.selectedFreeTestersCount <
              promoPreview.eligibleFreeTesters ? (
              <div className="flex items-center gap-2">
                <Select
                  disabled={disabled}
                  onValueChange={setSelectedTesterId}
                  value={activeTesterChoice}
                >
                  <SelectTrigger
                    aria-label="Choose a free 1.5 ml tester scent"
                    className="le-checkout-select-trigger h-9 flex-1 text-xs"
                  >
                    <SelectValue placeholder="Choose scent" />
                  </SelectTrigger>
                  <SelectContent
                    className="le-checkout-select-content max-h-60"
                    position="popper"
                  >
                    {inStockTesters.map((opt) => (
                      <SelectItem key={opt.variantId} value={opt.variantId}>
                        {opt.productName} ({opt.sizeLabel})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button
                  className="h-9 shrink-0 px-3 text-xs"
                  disabled={!canAddMoreFreeTesters}
                  onClick={() => onAddFreeTester(activeTesterChoice)}
                  size="sm"
                  type="button"
                >
                  Add Free
                </Button>
              </div>
            ) : null}
          </div>
        ) : promoPreview.bottlesNeededForNextFreeTester !== null ? (
          <div className="le-checkout-summary-box flex items-center gap-2 rounded-lg border px-3 py-2 text-xs text-muted-foreground">
            <Sparkles aria-hidden="true" className="size-3.5 shrink-0 text-primary" />
            <span>
              Add{" "}
              <strong className="font-semibold text-foreground">
                {promoPreview.bottlesNeededForNextFreeTester} more 15 ml{" "}
                {promoPreview.bottlesNeededForNextFreeTester === 1
                  ? "bottle"
                  : "bottles"}
              </strong>{" "}
              to unlock a free 1.5 ml tester.
            </span>
          </div>
        ) : null}

        <div className="flex flex-col gap-2 border-t border-border pt-4">
          <div className="flex justify-between text-sm text-muted-foreground">
            <span>Subtotal</span>
            <span className="font-medium tabular-nums text-foreground">
              {formatBdt(subtotalBdt)}
            </span>
          </div>
          <div className="flex justify-between text-sm text-muted-foreground">
            <span>
              Delivery (
              {deliveryArea === "INSIDE_DHAKA"
                ? "Inside Dhaka"
                : "Outside Dhaka"}
              )
            </span>
            <span className="font-medium tabular-nums text-foreground">
              {formatBdt(deliveryBdt)}
            </span>
          </div>
          <div className="flex justify-between border-t border-border pt-2.5 text-lg font-semibold text-foreground">
            <span>Total</span>
            <span className="tabular-nums text-primary">
              {formatBdt(totalBdt)}
            </span>
          </div>
          <p className="pt-1 text-xs leading-relaxed text-muted-foreground">
            Final totals and stock availability are confirmed on the server when
            your order is placed.
          </p>
        </div>
      </CardContent>
    </Card>
  );
}

export default function Checkout({
  deliverySettings: initialDeliverySettings,
  accounts: initialAccounts,
  promoSettings: initialPromoSettings,
  initialBundleOpen = null,
}: CheckoutProps) {
  const {
    entries,
    bundles,
    freeTesters,
    hydrated,
    updateQuantity,
    removeItem,
    addBundle,
    removeBundle,
    addFreeTester,
    decrementFreeTester,
    removeFreeTester,
    trimFreeTesters,
    clearBag,
  } = useShopBag();

  const [deliverySettings, setDeliverySettings] =
    useState<PublicDeliverySettings>(initialDeliverySettings);
  const [accounts, setAccounts] = useState<PaymentAccounts>(initialAccounts);
  const [promoSettings, setPromoSettings] =
    useState<PublicCheckoutPromoSettings>(initialPromoSettings);

  const [bundleDialogOpen, setBundleDialogOpen] = useState(false);
  const [bundleDialogType, setBundleDialogType] = useState<BagBundleType>(
    initialBundleOpen ?? "PICK_3_15ML",
  );
  const autoOpenedBundleRef = useRef(false);

  const [catalog, setCatalog] = useState<PublicProduct[]>([]);
  const [catalogStatus, setCatalogStatus] = useState<
    "idle" | "loading" | "ready" | "error"
  >("idle");
  const [catalogError, setCatalogError] = useState<string | null>(null);

  const [confirmedOrder, setConfirmedOrder] =
    useState<PublicOrderConfirmationOrder | null>(null);
  const [receiptChecked, setReceiptChecked] = useState(false);

  const [currentStep, setCurrentStep] = useState<1 | 2 | 3>(1);
  const [shippingForm, setShippingForm] = useState<CheckoutShippingForm>({
    firstName: "",
    lastName: "",
    phone: "",
    email: "",
    address: "",
    district: "Dhaka",
    thana: "",
    postCode: "",
    customerNote: "",
  });
  const [deliveryArea, setDeliveryArea] =
    useState<CheckoutDeliveryArea>("INSIDE_DHAKA");
  const [paymentState, setPaymentState] = useState<CheckoutPaymentState>(() => ({
    ...INITIAL_PAYMENT_STATE,
    method: initialAccounts.bkash
      ? "BKASH"
      : initialAccounts.nagad
        ? "NAGAD"
        : "COD",
    advanceProvider: initialAccounts.bkash ? "BKASH" : "NAGAD",
  }));
  const [agreeToTerms, setAgreeToTerms] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [shippingServerError, setShippingServerError] = useState<string | null>(
    null,
  );
  const [paymentServerError, setPaymentServerError] =
    useState<PaymentServerError | null>(null);
  const [touched, setTouched] = useState<
    Partial<Record<keyof CheckoutShippingForm, boolean>>
  >({});
  const [attemptedStep1, setAttemptedStep1] = useState(false);

  const submittingRef = useRef(false);
  const idempotencyRef = useRef<StoredIdempotencyRecord | null>(null);

  const hasBagItems = entries.length > 0 || bundles.length > 0;
  const isDhakaDistrict = shippingForm.district === "Dhaka";
  const effectiveDeliveryArea: CheckoutDeliveryArea = isDhakaDistrict
    ? deliveryArea
    : "OUTSIDE_DHAKA";

  // Check sessionStorage for a recent confirmation receipt once bag hydration completes
  useEffect(() => {
    if (!hydrated || receiptChecked) return;

    if (hasBagItems) {
      clearStoredOrderConfirmation();
    } else if (!initialBundleOpen) {
      const stored = readStoredOrderConfirmation();
      if (stored) {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- intentional one-time hydration of tab-scoped receipt
        setConfirmedOrder(stored);
      }
    }
    setReceiptChecked(true);
  }, [hydrated, receiptChecked, hasBagItems, initialBundleOpen]);

  // Auto-open bundle sheet once if ?bundle=15ml or ?bundle=30ml was passed
  useEffect(() => {
    if (
      !initialBundleOpen ||
      !hydrated ||
      !receiptChecked ||
      confirmedOrder ||
      autoOpenedBundleRef.current
    ) {
      return;
    }
    autoOpenedBundleRef.current = true;
    setBundleDialogType(initialBundleOpen);
    setBundleDialogOpen(true);
  }, [initialBundleOpen, hydrated, receiptChecked, confirmedOrder]);

  const handleCloseBundleDialog = useCallback(() => {
    setBundleDialogOpen(false);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      if (url.searchParams.has("bundle")) {
        url.searchParams.delete("bundle");
        const nextUrl =
          url.pathname +
          (url.searchParams.toString()
            ? `?${url.searchParams.toString()}`
            : "") +
          url.hash;
        window.history.replaceState(null, "", nextUrl);
      }
    }
  }, []);

  // If the shopper adds new items/bundles while viewing a previous receipt, exit receipt view cleanly
  useEffect(() => {
    if (!receiptChecked || !confirmedOrder) return;
    if (hasBagItems) {
      clearStoredOrderConfirmation();
      // eslint-disable-next-line react-hooks/set-state-in-effect -- clears previous receipt when a new bag is started
      setConfirmedOrder(null);
    }
  }, [hasBagItems, receiptChecked, confirmedOrder]);

  const loadCatalog = useCallback(async (signal?: AbortSignal) => {
    setCatalogStatus("loading");
    setCatalogError(null);
    try {
      const liveProducts = await fetchLivePublicProducts(signal);
      if (signal?.aborted) return;
      setCatalog(liveProducts);
      setCatalogStatus("ready");
    } catch (err) {
      if (signal?.aborted) return;
      setCatalogStatus("error");
      setCatalogError(
        err instanceof Error
          ? err.message
          : "Could not sync live product prices. Please try again.",
      );
    }
  }, []);

  const refreshLiveSettings = useCallback(async () => {
    const live = await fetchLiveCheckoutSettings();
    if (!live) return;
    setDeliverySettings(live.deliverySettings);
    setAccounts(live.accounts);
    setPromoSettings(live.promoSettings);
  }, []);

  useEffect(() => {
    if (
      !hydrated ||
      !receiptChecked ||
      confirmedOrder ||
      (!hasBagItems && !bundleDialogOpen)
    ) {
      return;
    }
    if (catalogStatus === "ready" || catalogStatus === "loading") {
      return;
    }
    const controller = new AbortController();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- syncs live catalog prices on mount or bundle open
    void loadCatalog(controller.signal);
    return () => {
      controller.abort();
    };
  }, [
    hydrated,
    receiptChecked,
    confirmedOrder,
    hasBagItems,
    bundleDialogOpen,
    catalogStatus,
    loadCatalog,
  ]);

  const syncedItems = useMemo(
    () => (catalogStatus === "ready" ? syncBagWithCatalog(entries, catalog) : []),
    [entries, catalog, catalogStatus],
  );

  const syncedBundles = useMemo(
    () =>
      catalogStatus === "ready"
        ? syncBagBundlesWithCatalog(bundles, catalog, promoSettings)
        : [],
    [bundles, catalog, catalogStatus, promoSettings],
  );

  const syncedFreeTesters = useMemo(
    () =>
      catalogStatus === "ready"
        ? syncFreeTestersWithCatalog(freeTesters, catalog)
        : [],
    [freeTesters, catalog, catalogStatus],
  );

  const inStockTesters = useMemo<InStockTesterOption[]>(() => {
    const list: InStockTesterOption[] = [];
    for (const product of catalog) {
      for (const variant of product.variants) {
        if (variant.sizeType === "TESTER_1_5ML" && variant.inStock) {
          list.push({
            variantId: variant.id,
            productName: product.name,
            sizeLabel: variant.sizeLabel,
          });
        }
      }
    }
    return list;
  }, [catalog]);

  const promoPreview = useMemo(
    () =>
      computeBagPromoPreview({
        syncedItems,
        syncedBundles,
        freeTesters,
        promos: promoSettings,
      }),
    [syncedItems, syncedBundles, freeTesters, promoSettings],
  );

  // Auto-trim excess free tester picks if 15 ml quantities drop or promo turns off
  useEffect(() => {
    if (catalogStatus !== "ready") return;
    if (
      promoPreview.selectedFreeTestersCount > promoPreview.eligibleFreeTesters
    ) {
      trimFreeTesters(promoPreview.eligibleFreeTesters);
    }
  }, [
    catalogStatus,
    promoPreview.selectedFreeTestersCount,
    promoPreview.eligibleFreeTesters,
    trimFreeTesters,
  ]);

  const hasUnavailableItems = useMemo(
    () =>
      syncedItems.some((item) => !item.inStock) ||
      syncedBundles.some((bundle) => !bundle.inStock) ||
      syncedFreeTesters.some((tester) => !tester.inStock),
    [syncedItems, syncedBundles, syncedFreeTesters],
  );

  const hasStandaloneTesterShortfall =
    promoPreview.standaloneTesterShortfall > 0;

  const subtotalBdt = useMemo(() => {
    const itemsTotal = syncedItems.reduce(
      (sum, item) => sum + (item.inStock ? item.lineTotalBdt : 0),
      0,
    );
    const bundlesTotal = syncedBundles.reduce(
      (sum, bundle) => sum + (bundle.inStock ? bundle.bundlePriceBdt : 0),
      0,
    );
    return itemsTotal + bundlesTotal;
  }, [syncedItems, syncedBundles]);

  const deliveryBdt =
    effectiveDeliveryArea === "INSIDE_DHAKA"
      ? deliverySettings.insideDhakaBdt
      : deliverySettings.outsideDhakaBdt;

  const totalBdt = subtotalBdt + deliveryBdt;

  const shippingErrors = useMemo(
    () => validateShippingForm(shippingForm),
    [shippingForm],
  );
  const isStep1Valid = Object.keys(shippingErrors).length === 0;

  const normalizedPhone = useMemo(
    () => normalizeBangladeshPhone(shippingForm.phone),
    [shippingForm.phone],
  );

  const shippingOptions = useMemo(
    () => [
      {
        id: "INSIDE_DHAKA" as const,
        name: "Inside Dhaka",
        time: isDhakaDistrict
          ? "1–2 business days · Cash on delivery available"
          : "Available for Dhaka district only",
        priceBdt: deliverySettings.insideDhakaBdt,
        disabled: !isDhakaDistrict,
      },
      {
        id: "OUTSIDE_DHAKA" as const,
        name: "Outside Dhaka",
        time: deliverySettings.requireAdvanceOutsideDhaka
          ? "2–4 business days · Delivery charge paid in advance (bKash / Nagad)"
          : "2–4 business days · Nationwide Pathao delivery",
        priceBdt: deliverySettings.outsideDhakaBdt,
        disabled: false,
      },
    ],
    [deliverySettings, isDhakaDistrict],
  );

  const handleFieldChange = (
    field: keyof CheckoutShippingForm,
    value: string,
  ) => {
    setShippingServerError(null);
    setSubmitError(null);
    setShippingForm((prev) => ({ ...prev, [field]: value }));
  };

  const handleDistrictChange = (nextDistrict: string) => {
    setShippingServerError(null);
    setSubmitError(null);
    setShippingForm((prev) => ({ ...prev, district: nextDistrict }));
    setTouched((prev) => ({ ...prev, district: true }));
    setDeliveryArea(
      nextDistrict === "Dhaka" ? "INSIDE_DHAKA" : "OUTSIDE_DHAKA",
    );
  };

  const markTouched = (field: keyof CheckoutShippingForm) => {
    setTouched((prev) => ({ ...prev, [field]: true }));
  };

  const showFieldError = (field: keyof ShippingErrors): string | undefined => {
    if (!attemptedStep1 && !touched[field]) return undefined;
    return shippingErrors[field];
  };

  const handleContinueToPayment = () => {
    setAttemptedStep1(true);
    setShippingServerError(null);
    if (
      !isStep1Valid ||
      hasUnavailableItems ||
      hasStandaloneTesterShortfall ||
      !hasBagItems
    ) {
      return;
    }
    if (!isDhakaDistrict && deliveryArea !== "OUTSIDE_DHAKA") {
      setDeliveryArea("OUTSIDE_DHAKA");
    }
    setCurrentStep(2);
  };

  const handlePlaceOrder = async () => {
    if (
      submittingRef.current ||
      !agreeToTerms ||
      hasUnavailableItems ||
      hasStandaloneTesterShortfall ||
      !hasBagItems
    ) {
      return;
    }

    submittingRef.current = true;
    setIsSubmitting(true);
    setSubmitError(null);
    setShippingServerError(null);
    setPaymentServerError(null);

    try {
      const effectiveFreeTesters =
        promoPreview.eligibleFreeTesters > 0 ? freeTesters : [];
      const payload = buildPublicOrderRequestPayload({
        shipping: shippingForm,
        deliveryArea: effectiveDeliveryArea,
        entries,
        bundles,
        freeTesters: effectiveFreeTesters,
        paymentState,
        subtotalBdt,
        deliveryFeeBdt: deliveryBdt,
        requireAdvanceOutsideDhaka:
          deliverySettings.requireAdvanceOutsideDhaka,
      });

      const fingerprint = computeCheckoutPayloadFingerprint(payload);
      const idempotencyRecord = resolveIdempotencyRecord(
        fingerprint,
        idempotencyRef.current,
      );
      idempotencyRef.current = idempotencyRecord;

      const response = await submitPublicOrder(payload, idempotencyRecord.key);

      // Clear idempotency key, persist safe receipt BEFORE clearing bag so
      // empty-bag state never flashes or replaces the confirmation view.
      clearStoredIdempotencyRecord();
      idempotencyRef.current = null;
      writeStoredOrderConfirmation(response.order);
      setConfirmedOrder(response.order);
      clearBag();
    } catch (err) {
      if (err instanceof CheckoutApiError) {
        if (err.code === "DUPLICATE_TRANSACTION_ID") {
          clearStoredIdempotencyRecord();
          idempotencyRef.current = null;
          setPaymentServerError({
            message:
              "This transaction ID was already used for another order. Please check your SMS/app and enter the correct ID.",
            field: "transactionId",
          });
          setCurrentStep(2);
          return;
        }

        if (err.code === "ADVANCE_PAYMENT_REQUIRED") {
          clearStoredIdempotencyRecord();
          idempotencyRef.current = null;
          setPaymentServerError({
            message: err.message,
          });
          setCurrentStep(2);
          return;
        }

        if (
          err.code === "INSUFFICIENT_STOCK" ||
          err.code === "VARIANT_UNAVAILABLE"
        ) {
          clearStoredIdempotencyRecord();
          idempotencyRef.current = null;
          setSubmitError(
            `${err.message} Please adjust quantities or swap a scent in your Order Summary.`,
          );
          void loadCatalog();
          return;
        }

        if (
          err.code === "FREE_TESTER_LIMIT_EXCEEDED" ||
          err.code === "INVALID_BUNDLE" ||
          err.code === "INVALID_BUNDLE_SIZE" ||
          err.code === "MIN_STANDALONE_TESTERS"
        ) {
          clearStoredIdempotencyRecord();
          idempotencyRef.current = null;
          void Promise.all([refreshLiveSettings(), loadCatalog()]);
          if (err.code === "MIN_STANDALONE_TESTERS") {
            const minTesters =
              err.details?.minStandaloneTesters ??
              promoSettings.minStandaloneTesters;
            setSubmitError(
              `Testers ordered on their own require at least ${minTesters} testers. Increase the quantity or add a perfume bottle.`,
            );
          } else {
            setSubmitError(
              `${err.message} Store settings have been refreshed — please review your Order Summary and try again.`,
            );
          }
          return;
        }

        if (err.code === "IDEMPOTENCY_KEY_CONFLICT") {
          clearStoredIdempotencyRecord();
          idempotencyRef.current = null;
          setSubmitError(
            "Your order details changed since the last attempt. Please click Place Order once more.",
          );
          return;
        }

        if (err.code === "VALIDATION_ERROR") {
          clearStoredIdempotencyRecord();
          idempotencyRef.current = null;
          const fieldErrors = err.details?.fieldErrors ?? {};
          const paymentErrs = fieldErrors.payment;
          const shippingErrs = fieldErrors.shipping ?? fieldErrors.deliveryArea;

          if (paymentErrs && paymentErrs.length > 0) {
            setPaymentServerError({
              message:
                paymentErrs[0] ??
                "Please check your payment details and try again.",
            });
            setCurrentStep(2);
            return;
          }

          if (shippingErrs && shippingErrs.length > 0) {
            setShippingServerError(
              shippingErrs[0] ??
                "Please review your shipping address and delivery area.",
            );
            setCurrentStep(1);
            return;
          }

          setSubmitError(err.message);
          return;
        }

        setSubmitError(err.message);
      } else {
        setSubmitError(
          "Could not complete your order. Please try again — your order will not be created twice.",
        );
      }
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  if (confirmedOrder) {
    return <CheckoutConfirmation order={confirmedOrder} />;
  }

  const isLoading =
    !hydrated ||
    !receiptChecked ||
    (hasBagItems && (catalogStatus === "idle" || catalogStatus === "loading"));

  return (
    <div className="le-checkout mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 pt-24 pb-12 sm:px-6 sm:pt-28">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex flex-col items-start gap-3">
          <Button
            asChild
            className="-ml-2 text-muted-foreground hover:text-foreground"
            size="sm"
            variant="ghost"
          >
            <Link href="/#collection">
              <ChevronLeft aria-hidden="true" className="size-4" />
              Back to Shop
            </Link>
          </Button>
          <div className="flex flex-col gap-1.5">
            <h1 className="font-serif text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
              Checkout
            </h1>
            <p className="text-sm text-muted-foreground">
              Complete your purchase securely
            </p>
          </div>
        </div>
        <Badge
          className="flex items-center gap-1.5 border border-border px-3 py-1 text-xs"
          variant="secondary"
        >
          <Shield aria-hidden="true" className="size-3.5 text-primary" />
          SSL Secured
        </Badge>
      </div>

      {/* Progress Steps */}
      <div
        aria-label="Checkout steps"
        className="flex items-center justify-start gap-4 py-2 sm:gap-6"
      >
        {[
          { step: 1, label: "Shipping", icon: Truck },
          { step: 2, label: "Payment", icon: CreditCard },
          { step: 3, label: "Review", icon: Check },
        ].map(({ step, label, icon: Icon }, index) => (
          <div className="flex items-center gap-2" key={step}>
            <div className="flex items-center gap-2">
              <div
                aria-current={currentStep === step ? "step" : undefined}
                className={cn(
                  "flex size-8 items-center justify-center rounded-full border-2 transition-colors",
                  currentStep >= step
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border text-muted-foreground",
                )}
              >
                {currentStep > step ? (
                  <Check aria-hidden="true" className="size-4" />
                ) : (
                  <Icon aria-hidden="true" className="size-4" />
                )}
              </div>
              <span
                className={cn(
                  "hidden text-sm font-medium sm:block",
                  currentStep >= step
                    ? "text-foreground"
                    : "text-muted-foreground",
                )}
              >
                {label}
              </span>
            </div>
            {index < 2 ? (
              <div
                aria-hidden="true"
                className={cn(
                  "h-0.5 w-8 transition-colors",
                  currentStep > step ? "bg-primary" : "bg-border",
                )}
              />
            ) : null}
          </div>
        ))}
      </div>

      {/* Loading State */}
      {isLoading ? (
        <CheckoutSkeleton />
      ) : !hasBagItems ? (
        /* Empty Bag State */
        <Card className="mx-auto my-4 w-full max-w-xl">
          <CardContent className="flex flex-col items-center gap-4 px-6 py-10 text-center">
            <div className="le-checkout-summary-box flex size-14 items-center justify-center rounded-full border">
              <ShoppingBag aria-hidden="true" className="size-6 text-primary" />
            </div>
            <div className="flex flex-col gap-1.5">
              <h2 className="font-serif text-2xl font-semibold text-foreground">
                Your bag is empty
              </h2>
              <p className="max-w-md text-sm text-muted-foreground">
                Explore our inspired fragrances and add a 15 ml, 30 ml, or 1.5
                ml tester to start your order.
              </p>
            </div>
            <div className="mt-2 flex flex-wrap items-center justify-center gap-3">
              <Button asChild size="lg">
                <Link href="/#collection">Browse Collection</Link>
              </Button>
              <Button
                className="border-border bg-transparent text-foreground hover:bg-accent hover:text-foreground"
                onClick={() => {
                  setBundleDialogType("PICK_3_15ML");
                  setBundleDialogOpen(true);
                }}
                size="lg"
                type="button"
                variant="outline"
              >
                <PackagePlus aria-hidden="true" className="size-4" />
                Build Pick any 3 Bundle
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : catalogStatus === "error" ? (
        /* Catalog Sync Error State */
        <Card className="mx-auto my-4 w-full max-w-xl">
          <CardContent className="flex flex-col items-center gap-4 px-6 py-10 text-center">
            <div className="le-checkout-error-banner flex size-14 items-center justify-center rounded-full border">
              <AlertTriangle aria-hidden="true" className="size-6" />
            </div>
            <div className="flex flex-col gap-1.5">
              <h2 className="font-serif text-2xl font-semibold text-foreground">
                Could not load live prices
              </h2>
              <p className="max-w-md text-sm text-muted-foreground">
                {catalogError ??
                  "We could not verify current prices and stock. Please try again."}
              </p>
            </div>
            <Button
              className="mt-2"
              onClick={() => {
                void loadCatalog();
              }}
              size="lg"
              type="button"
            >
              <RefreshCw aria-hidden="true" className="size-4" />
              Try again
            </Button>
          </CardContent>
        </Card>
      ) : (
        /* Main 2-Column Layout */
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <div className="flex flex-col gap-6 lg:col-span-2">
            {/* Step 1: Shipping Information */}
            {currentStep === 1 ? (
              <Card className="flex flex-col gap-6">
                <CardHeader>
                  <h2 className="flex items-center gap-2 font-serif text-2xl font-semibold text-foreground">
                    <MapPin
                      aria-hidden="true"
                      className="size-5 text-primary"
                    />
                    Shipping Information
                  </h2>
                </CardHeader>

                <CardContent className="flex flex-col gap-5">
                  {shippingServerError ? (
                    <div
                      className="le-checkout-error-banner flex items-start gap-2.5 rounded-lg border p-3.5 text-sm"
                      role="alert"
                    >
                      <AlertTriangle
                        aria-hidden="true"
                        className="mt-0.5 size-4 shrink-0 text-[var(--co-error)]"
                      />
                      <span>{shippingServerError}</span>
                    </div>
                  ) : null}

                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <div className="flex flex-col gap-2">
                      <Label
                        className="text-foreground"
                        htmlFor="checkout-first-name"
                      >
                        First Name *
                      </Label>
                      <div className="relative">
                        <User
                          aria-hidden="true"
                          className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground"
                        />
                        <Input
                          aria-invalid={Boolean(showFieldError("firstName"))}
                          autoComplete="given-name"
                          className="le-checkout-input h-11 pl-10"
                          id="checkout-first-name"
                          onBlur={() => markTouched("firstName")}
                          onChange={(e) =>
                            handleFieldChange("firstName", e.target.value)
                          }
                          placeholder="Ayman"
                          required
                          value={shippingForm.firstName}
                        />
                      </div>
                      {showFieldError("firstName") ? (
                        <p className="le-checkout-error-text text-xs">
                          {showFieldError("firstName")}
                        </p>
                      ) : null}
                    </div>

                    <div className="flex flex-col gap-2">
                      <Label
                        className="text-foreground"
                        htmlFor="checkout-last-name"
                      >
                        Last Name *
                      </Label>
                      <Input
                        aria-invalid={Boolean(showFieldError("lastName"))}
                        autoComplete="family-name"
                        className="le-checkout-input h-11"
                        id="checkout-last-name"
                        onBlur={() => markTouched("lastName")}
                        onChange={(e) =>
                          handleFieldChange("lastName", e.target.value)
                        }
                        placeholder="Rahman"
                        required
                        value={shippingForm.lastName}
                      />
                      {showFieldError("lastName") ? (
                        <p className="le-checkout-error-text text-xs">
                          {showFieldError("lastName")}
                        </p>
                      ) : null}
                    </div>

                    <div className="flex flex-col gap-2">
                      <Label
                        className="text-foreground"
                        htmlFor="checkout-phone"
                      >
                        Phone *
                      </Label>
                      <div className="relative">
                        <Phone
                          aria-hidden="true"
                          className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground"
                        />
                        <Input
                          aria-invalid={Boolean(showFieldError("phone"))}
                          autoComplete="tel"
                          className="le-checkout-input h-11 pl-10"
                          id="checkout-phone"
                          inputMode="tel"
                          onBlur={() => markTouched("phone")}
                          onChange={(e) =>
                            handleFieldChange("phone", e.target.value)
                          }
                          placeholder="01712-345678"
                          required
                          type="tel"
                          value={shippingForm.phone}
                        />
                      </div>
                      {showFieldError("phone") ? (
                        <p className="le-checkout-error-text text-xs">
                          {showFieldError("phone")}
                        </p>
                      ) : (
                        <p className="text-xs text-muted-foreground">
                          Bangladesh mobile number (01XXXXXXXXX) for delivery
                          updates.
                        </p>
                      )}
                    </div>

                    <div className="flex flex-col gap-2">
                      <Label
                        className="text-foreground"
                        htmlFor="checkout-email"
                      >
                        Email{" "}
                        <span className="font-normal text-muted-foreground">
                          (optional)
                        </span>
                      </Label>
                      <div className="relative">
                        <Mail
                          aria-hidden="true"
                          className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground"
                        />
                        <Input
                          aria-invalid={Boolean(showFieldError("email"))}
                          autoComplete="email"
                          className="le-checkout-input h-11 pl-10"
                          id="checkout-email"
                          onBlur={() => markTouched("email")}
                          onChange={(e) =>
                            handleFieldChange("email", e.target.value)
                          }
                          placeholder="you@example.com"
                          type="email"
                          value={shippingForm.email}
                        />
                      </div>
                      {showFieldError("email") ? (
                        <p className="le-checkout-error-text text-xs">
                          {showFieldError("email")}
                        </p>
                      ) : null}
                    </div>
                  </div>

                  <div className="flex flex-col gap-2">
                    <Label
                      className="text-foreground"
                      htmlFor="checkout-address"
                    >
                      Delivery Address *
                    </Label>
                    <Input
                      aria-invalid={Boolean(showFieldError("address"))}
                      autoComplete="street-address"
                      className="le-checkout-input h-11"
                      id="checkout-address"
                      onBlur={() => markTouched("address")}
                      onChange={(e) =>
                        handleFieldChange("address", e.target.value)
                      }
                      placeholder="House, Road, Block / Apartment"
                      required
                      value={shippingForm.address}
                    />
                    {showFieldError("address") ? (
                      <p className="le-checkout-error-text text-xs">
                        {showFieldError("address")}
                      </p>
                    ) : null}
                  </div>

                  <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                    <div className="flex flex-col gap-2">
                      <Label
                        className="text-foreground"
                        htmlFor="checkout-district"
                      >
                        District / City *
                      </Label>
                      <Select
                        onValueChange={handleDistrictChange}
                        value={shippingForm.district}
                      >
                        <SelectTrigger
                          aria-invalid={Boolean(showFieldError("district"))}
                          className="le-checkout-select-trigger h-11 w-full text-sm"
                          id="checkout-district"
                        >
                          <SelectValue placeholder="Select district" />
                        </SelectTrigger>
                        <SelectContent
                          className="le-checkout-select-content max-h-72"
                          position="popper"
                        >
                          {BANGLADESH_DISTRICTS.map((district) => (
                            <SelectItem key={district} value={district}>
                              {district}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      {showFieldError("district") ? (
                        <p className="le-checkout-error-text text-xs">
                          {showFieldError("district")}
                        </p>
                      ) : null}
                    </div>

                    <div className="flex flex-col gap-2">
                      <Label
                        className="text-foreground"
                        htmlFor="checkout-thana"
                      >
                        Area / Thana *
                      </Label>
                      <Input
                        aria-invalid={Boolean(showFieldError("thana"))}
                        autoComplete="address-level2"
                        className="le-checkout-input h-11"
                        id="checkout-thana"
                        onBlur={() => markTouched("thana")}
                        onChange={(e) =>
                          handleFieldChange("thana", e.target.value)
                        }
                        placeholder="e.g. Dhanmondi, Uttara"
                        required
                        value={shippingForm.thana}
                      />
                      {showFieldError("thana") ? (
                        <p className="le-checkout-error-text text-xs">
                          {showFieldError("thana")}
                        </p>
                      ) : null}
                    </div>

                    <div className="flex flex-col gap-2">
                      <Label
                        className="text-foreground"
                        htmlFor="checkout-postcode"
                      >
                        Post Code{" "}
                        <span className="font-normal text-muted-foreground">
                          (optional)
                        </span>
                      </Label>
                      <Input
                        autoComplete="postal-code"
                        className="le-checkout-input h-11"
                        id="checkout-postcode"
                        inputMode="numeric"
                        maxLength={10}
                        onChange={(e) =>
                          handleFieldChange("postCode", e.target.value)
                        }
                        placeholder="e.g. 1209"
                        value={shippingForm.postCode}
                      />
                    </div>
                  </div>

                  {/* Optional Delivery Note */}
                  <div className="flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-2">
                      <Label
                        className="text-foreground"
                        htmlFor="checkout-customer-note"
                      >
                        Delivery Note{" "}
                        <span className="font-normal text-muted-foreground">
                          (optional)
                        </span>
                      </Label>
                      <span className="text-xs tabular-nums text-muted-foreground">
                        {shippingForm.customerNote.length} /{" "}
                        {MAX_CUSTOMER_NOTE_LENGTH}
                      </span>
                    </div>
                    <Textarea
                      className="le-checkout-input min-h-20 resize-y"
                      id="checkout-customer-note"
                      maxLength={MAX_CUSTOMER_NOTE_LENGTH}
                      onChange={(e) =>
                        handleFieldChange("customerNote", e.target.value)
                      }
                      placeholder="e.g. Call before arriving, leave at gate"
                      rows={2}
                      value={shippingForm.customerNote}
                    />
                  </div>

                  {/* Shipping Method */}
                  <div className="flex flex-col gap-3 border-t border-border pt-5">
                    <Label className="text-foreground">Shipping Method</Label>
                    <div
                      aria-label="Shipping method"
                      className="flex flex-col gap-3"
                      role="radiogroup"
                    >
                      {shippingOptions.map((option) => {
                        const selected = effectiveDeliveryArea === option.id;
                        return (
                          <button
                            aria-checked={selected}
                            aria-disabled={option.disabled}
                            className="le-checkout-option w-full rounded-lg border p-3.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                            data-selected={selected ? "true" : "false"}
                            disabled={option.disabled}
                            key={option.id}
                            onClick={() => {
                              if (!option.disabled) {
                                setShippingServerError(null);
                                setSubmitError(null);
                                setDeliveryArea(option.id);
                              }
                            }}
                            role="radio"
                            type="button"
                          >
                            <div className="flex items-center justify-between gap-4">
                              <div className="flex items-center gap-3">
                                <span
                                  aria-hidden="true"
                                  className={cn(
                                    "flex size-4 shrink-0 items-center justify-center rounded-full border-2 transition-colors",
                                    selected
                                      ? "border-primary bg-primary"
                                      : "border-muted-foreground",
                                  )}
                                >
                                  {selected ? (
                                    <span className="size-1.5 rounded-full bg-primary-foreground" />
                                  ) : null}
                                </span>
                                <div>
                                  <div className="font-medium text-foreground">
                                    {option.name}
                                  </div>
                                  <div className="text-xs text-muted-foreground sm:text-sm">
                                    {option.time}
                                  </div>
                                </div>
                              </div>
                              <div className="shrink-0 font-semibold tabular-nums text-foreground">
                                {formatBdt(option.priceBdt)}
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {hasUnavailableItems ? (
                    <div
                      className="le-checkout-error-banner flex items-start gap-2.5 rounded-lg border p-3.5 text-sm"
                      role="alert"
                    >
                      <AlertTriangle
                        aria-hidden="true"
                        className="mt-0.5 size-4 shrink-0 text-[var(--co-error)]"
                      />
                      <span>
                        One or more items in your bag are out of stock or no
                        longer available. Remove them in the Order Summary to
                        continue.
                      </span>
                    </div>
                  ) : null}
                </CardContent>

                <CardFooter className="flex justify-end">
                  <Button
                    disabled={
                      !isStep1Valid ||
                      hasUnavailableItems ||
                      hasStandaloneTesterShortfall
                    }
                    onClick={handleContinueToPayment}
                    size="lg"
                    type="button"
                  >
                    Continue to Payment
                  </Button>
                </CardFooter>
              </Card>
            ) : currentStep === 2 ? (
              /* Step 2: Payment Information */
              <CheckoutPaymentStep
                accounts={accounts}
                deliveryFeeBdt={deliveryBdt}
                isOutsideDhaka={effectiveDeliveryArea === "OUTSIDE_DHAKA"}
                onBack={() => {
                  setSubmitError(null);
                  setCurrentStep(1);
                }}
                onChange={(next) => {
                  setSubmitError(null);
                  setPaymentState(next);
                }}
                onClearServerError={() => setPaymentServerError(null)}
                onContinue={() => {
                  setPaymentServerError(null);
                  setSubmitError(null);
                  setCurrentStep(3);
                }}
                requireAdvanceOutsideDhaka={
                  deliverySettings.requireAdvanceOutsideDhaka
                }
                serverError={paymentServerError}
                subtotalBdt={subtotalBdt}
                value={paymentState}
              />
            ) : (
              /* Step 3: Review Your Order */
              <Card className="flex flex-col gap-6">
                <CardHeader>
                  <h2 className="flex items-center gap-2 font-serif text-2xl font-semibold text-foreground">
                    <Check
                      aria-hidden="true"
                      className="size-5 text-primary"
                    />
                    Review Your Order
                  </h2>
                </CardHeader>

                <CardContent className="flex flex-col gap-6">
                  {/* Shipping Address Review */}
                  <div className="flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold text-foreground">
                        Shipping Address
                      </h3>
                      <Button
                        className="h-auto px-2 py-1 text-xs text-primary hover:bg-accent hover:text-primary"
                        disabled={isSubmitting}
                        onClick={() => {
                          setSubmitError(null);
                          setCurrentStep(1);
                        }}
                        size="sm"
                        type="button"
                        variant="ghost"
                      >
                        Edit
                      </Button>
                    </div>
                    <div className="le-checkout-summary-box flex flex-col gap-1 rounded-lg border p-3.5 text-sm">
                      <p className="font-medium text-foreground">
                        {shippingForm.firstName.trim()}{" "}
                        {shippingForm.lastName.trim()}
                      </p>
                      <p className="text-muted-foreground">
                        {normalizedPhone ?? shippingForm.phone.trim()}
                        {shippingForm.email.trim()
                          ? ` · ${shippingForm.email.trim()}`
                          : ""}
                      </p>
                      <p className="text-muted-foreground">
                        {shippingForm.address.trim()},{" "}
                        {shippingForm.thana.trim()}, {shippingForm.district}
                        {shippingForm.postCode.trim()
                          ? ` ${shippingForm.postCode.trim()}`
                          : ""}
                      </p>
                      {shippingForm.customerNote.trim() ? (
                        <p className="pt-1 text-xs text-muted-foreground">
                          <span className="font-medium text-foreground">
                            Note:
                          </span>{" "}
                          {shippingForm.customerNote.trim()}
                        </p>
                      ) : null}
                      <p className="pt-1 text-xs font-medium text-primary">
                        {effectiveDeliveryArea === "INSIDE_DHAKA"
                          ? `Inside Dhaka Delivery (${formatBdt(deliverySettings.insideDhakaBdt)})`
                          : `Outside Dhaka Delivery (${formatBdt(deliverySettings.outsideDhakaBdt)})`}
                      </p>
                    </div>
                  </div>

                  {/* Payment Method Review */}
                  <div className="flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-semibold text-foreground">
                        Payment Method
                      </h3>
                      <Button
                        className="h-auto px-2 py-1 text-xs text-primary hover:bg-accent hover:text-primary"
                        disabled={isSubmitting}
                        onClick={() => {
                          setSubmitError(null);
                          setCurrentStep(2);
                        }}
                        size="sm"
                        type="button"
                        variant="ghost"
                      >
                        Edit
                      </Button>
                    </div>
                    <CheckoutPaymentReview
                      deliveryFeeBdt={deliveryBdt}
                      isOutsideDhaka={effectiveDeliveryArea === "OUTSIDE_DHAKA"}
                      requireAdvanceOutsideDhaka={
                        deliverySettings.requireAdvanceOutsideDhaka
                      }
                      state={paymentState}
                      subtotalBdt={subtotalBdt}
                    />
                  </div>

                  {/* Return Policy & Order Terms */}
                  <div className="flex items-start gap-3 border-t border-border pt-4">
                    <Checkbox
                      checked={agreeToTerms}
                      className="mt-0.5"
                      disabled={isSubmitting}
                      id="checkout-agree-terms"
                      onCheckedChange={(checked) => {
                        setAgreeToTerms(checked === true);
                      }}
                    />
                    <Label
                      className="cursor-pointer text-sm leading-relaxed font-normal text-muted-foreground"
                      htmlFor="checkout-agree-terms"
                    >
                      I confirm my shipping and payment details are accurate and
                      understand that replacements or refunds apply only to
                      damaged or wrong items reported within 48 hours with an
                      unboxing video.
                    </Label>
                  </div>

                  {hasUnavailableItems ? (
                    <div
                      className="le-checkout-error-banner flex items-start gap-2.5 rounded-lg border p-3.5 text-sm"
                      role="alert"
                    >
                      <AlertTriangle
                        aria-hidden="true"
                        className="mt-0.5 size-4 shrink-0 text-[var(--co-error)]"
                      />
                      <span>
                        One or more items in your bag are out of stock or no
                        longer available. Remove them in the Order Summary
                        before placing an order.
                      </span>
                    </div>
                  ) : null}

                  {submitError ? (
                    <div
                      className="le-checkout-error-banner flex items-start gap-2.5 rounded-lg border p-3.5 text-sm"
                      role="alert"
                    >
                      <AlertTriangle
                        aria-hidden="true"
                        className="mt-0.5 size-4 shrink-0 text-[var(--co-error)]"
                      />
                      <span>{submitError}</span>
                    </div>
                  ) : null}
                </CardContent>

                <CardFooter className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-5">
                  <Button
                    className="flex items-center gap-2 border-border bg-transparent text-foreground hover:bg-accent hover:text-foreground"
                    disabled={isSubmitting}
                    onClick={() => {
                      setSubmitError(null);
                      setCurrentStep(2);
                    }}
                    size="lg"
                    type="button"
                    variant="outline"
                  >
                    <ChevronLeft aria-hidden="true" className="size-4" />
                    Back
                  </Button>
                  <Button
                    className="flex items-center gap-2"
                    disabled={
                      isSubmitting ||
                      !agreeToTerms ||
                      hasUnavailableItems ||
                      hasStandaloneTesterShortfall
                    }
                    onClick={() => {
                      void handlePlaceOrder();
                    }}
                    size="lg"
                    type="button"
                  >
                    {isSubmitting ? (
                      <>
                        <Loader2
                          aria-hidden="true"
                          className="size-4 animate-spin"
                        />
                        Placing Order…
                      </>
                    ) : (
                      <>
                        <SendHorizontal aria-hidden="true" className="size-4" />
                        Place Order · {formatBdt(totalBdt)}
                      </>
                    )}
                  </Button>
                </CardFooter>
              </Card>
            )}
          </div>

          {/* Order Summary Sidebar */}
          <div className="flex flex-col gap-4">
            <OrderSummaryCard
              bundles={syncedBundles}
              deliveryArea={effectiveDeliveryArea}
              deliveryBdt={deliveryBdt}
              disabled={isSubmitting}
              freeTesters={syncedFreeTesters}
              inStockTesters={inStockTesters}
              items={syncedItems}
              onAddFreeTester={(variantId) =>
                addFreeTester(variantId, promoPreview.eligibleFreeTesters)
              }
              onDecrementFreeTester={decrementFreeTester}
              onOpenBundleBuilder={() => {
                setBundleDialogType("PICK_3_15ML");
                setBundleDialogOpen(true);
              }}
              onRemoveBundle={removeBundle}
              onRemoveFreeTester={removeFreeTester}
              onRemoveItem={removeItem}
              onUpdateQuantity={updateQuantity}
              promoPreview={promoPreview}
              promoSettings={promoSettings}
              subtotalBdt={subtotalBdt}
              totalBdt={totalBdt}
            />

            <Card>
              <CardContent className="p-4">
                <div className="flex items-center gap-3 text-sm">
                  <Shield
                    aria-hidden="true"
                    className="size-5 shrink-0 text-primary"
                  />
                  <div>
                    <div className="font-medium text-foreground">
                      Secure &amp; Encrypted
                    </div>
                    <div className="text-xs text-muted-foreground sm:text-sm">
                      Your details are protected with SSL encryption
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      )}

      <CheckoutBundleDialog
        catalog={catalog}
        catalogError={catalogError}
        catalogLoading={
          catalogStatus === "loading" ||
          (bundleDialogOpen && catalogStatus === "idle")
        }
        existingBundleCount={bundles.length}
        initialBundleType={bundleDialogType}
        onAddBundle={(bundleType, variantIds) => {
          addBundle(bundleType, variantIds);
          setSubmitError(null);
        }}
        onClose={handleCloseBundleDialog}
        onRetryCatalog={() => {
          void loadCatalog();
        }}
        open={bundleDialogOpen}
        promos={promoSettings}
      />
    </div>
  );
}

export { Checkout };
