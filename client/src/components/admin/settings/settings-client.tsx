"use client";

import AdminPageHeader from "@/components/admin/admin-page-header";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  formatAdminBdt,
  formatDhakaDateTime,
} from "@/lib/admin-orders-types";
import {
  WALLET_ACCOUNT_TYPE_LABELS,
  type AdminStoreSettings,
  type AdminStoreSettingsResponse,
  type AdminWalletAccountType,
} from "@/lib/admin-settings-types";
import { normalizeBangladeshPhone } from "@/lib/bd-districts";
import {
  AlertTriangle,
  CheckCircle2,
  Gift,
  History,
  Info,
  Loader2,
  RotateCcw,
  Save,
  Truck,
  Wallet,
} from "lucide-react";
import { type FormEvent, useRef, useState } from "react";

interface SettingsClientProps {
  initialData: AdminStoreSettingsResponse;
}

const NO_SPINNER_CLASS =
  "gd-input [appearance:textfield] [-moz-appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none";

interface FormDraft {
  bkashNumber: string;
  bkashAccountType: AdminWalletAccountType;
  nagadNumber: string;
  nagadAccountType: AdminWalletAccountType;
  deliveryInsideDhakaBdt: string;
  deliveryOutsideDhakaBdt: string;
  requireAdvanceOutsideDhaka: boolean;
  bundle3x15mlPriceBdt: string;
  bundle3x30mlPriceBdt: string;
  minStandaloneTesters: string;
  freeTesterOn3x15mlEnabled: boolean;
  freeTesterEvery15mlCount: string;
  freeTesterAppliesToBundle: boolean;
}

function toDraft(s: AdminStoreSettings): FormDraft {
  return {
    bkashNumber: s.bkashNumber ?? "",
    bkashAccountType: s.bkashAccountType,
    nagadNumber: s.nagadNumber ?? "",
    nagadAccountType: s.nagadAccountType,
    deliveryInsideDhakaBdt: String(s.deliveryInsideDhakaBdt),
    deliveryOutsideDhakaBdt: String(s.deliveryOutsideDhakaBdt),
    requireAdvanceOutsideDhaka: s.requireAdvanceOutsideDhaka,
    bundle3x15mlPriceBdt: String(s.bundle3x15mlPriceBdt),
    bundle3x30mlPriceBdt: String(s.bundle3x30mlPriceBdt),
    minStandaloneTesters: String(s.minStandaloneTesters),
    freeTesterOn3x15mlEnabled: s.freeTesterOn3x15mlEnabled,
    freeTesterEvery15mlCount: String(s.freeTesterEvery15mlCount),
    freeTesterAppliesToBundle: s.freeTesterAppliesToBundle,
  };
}

function parseNonNegInt(raw: string, label: string, min = 0, max = 100_000): {
  ok: true;
  value: number;
} | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) {
    return { ok: false, error: `${label} must be a whole number.` };
  }
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isSafeInteger(parsed) || parsed < min || parsed > max) {
    return {
      ok: false,
      error: `${label} must be between ${min} and ${max.toLocaleString("en-US")}.`,
    };
  }
  return { ok: true, value: parsed };
}

export default function SettingsClient({ initialData }: SettingsClientProps) {
  const [data, setData] = useState<AdminStoreSettingsResponse>(initialData);
  const [draft, setDraft] = useState<FormDraft>(() =>
    toDraft(initialData.settings),
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const savingRef = useRef(false);
  const { settings, auditLogs } = data;

  const isDirty =
    draft.bkashNumber.trim() !== (settings.bkashNumber ?? "") ||
    draft.bkashAccountType !== settings.bkashAccountType ||
    draft.nagadNumber.trim() !== (settings.nagadNumber ?? "") ||
    draft.nagadAccountType !== settings.nagadAccountType ||
    draft.deliveryInsideDhakaBdt.trim() !==
      String(settings.deliveryInsideDhakaBdt) ||
    draft.deliveryOutsideDhakaBdt.trim() !==
      String(settings.deliveryOutsideDhakaBdt) ||
    draft.requireAdvanceOutsideDhaka !== settings.requireAdvanceOutsideDhaka ||
    draft.bundle3x15mlPriceBdt.trim() !==
      String(settings.bundle3x15mlPriceBdt) ||
    draft.bundle3x30mlPriceBdt.trim() !==
      String(settings.bundle3x30mlPriceBdt) ||
    draft.minStandaloneTesters.trim() !==
      String(settings.minStandaloneTesters) ||
    draft.freeTesterOn3x15mlEnabled !== settings.freeTesterOn3x15mlEnabled ||
    draft.freeTesterEvery15mlCount.trim() !==
      String(settings.freeTesterEvery15mlCount) ||
    draft.freeTesterAppliesToBundle !== settings.freeTesterAppliesToBundle;

  function updateDraft<K extends keyof FormDraft>(key: K, value: FormDraft[K]) {
    setDraft((prev) => ({ ...prev, [key]: value }));
    setError(null);
    setSuccess(null);
  }

  function handleReset() {
    setDraft(toDraft(settings));
    setError(null);
    setSuccess(null);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (savingRef.current) return;

    const bkashRaw = draft.bkashNumber.trim();
    const nagadRaw = draft.nagadNumber.trim();

    let bkashNormalized: string | null = null;
    if (bkashRaw.length > 0) {
      const normalized = normalizeBangladeshPhone(bkashRaw);
      if (!normalized) {
        setError(
          "bKash number must be a valid 11-digit Bangladesh mobile number (01XXXXXXXXX) or left blank.",
        );
        return;
      }
      bkashNormalized = normalized;
    }

    let nagadNormalized: string | null = null;
    if (nagadRaw.length > 0) {
      const normalized = normalizeBangladeshPhone(nagadRaw);
      if (!normalized) {
        setError(
          "Nagad number must be a valid 11-digit Bangladesh mobile number (01XXXXXXXXX) or left blank.",
        );
        return;
      }
      nagadNormalized = normalized;
    }

    const insideCheck = parseNonNegInt(
      draft.deliveryInsideDhakaBdt,
      "Inside Dhaka delivery charge",
    );
    if (!insideCheck.ok) {
      setError(insideCheck.error);
      return;
    }

    const outsideCheck = parseNonNegInt(
      draft.deliveryOutsideDhakaBdt,
      "Outside Dhaka delivery charge",
    );
    if (!outsideCheck.ok) {
      setError(outsideCheck.error);
      return;
    }

    const bundle15Check = parseNonNegInt(
      draft.bundle3x15mlPriceBdt,
      "3×15 ml bundle price",
    );
    if (!bundle15Check.ok) {
      setError(bundle15Check.error);
      return;
    }

    const bundle30Check = parseNonNegInt(
      draft.bundle3x30mlPriceBdt,
      "3×30 ml bundle price",
    );
    if (!bundle30Check.ok) {
      setError(bundle30Check.error);
      return;
    }

    const minTestersCheck = parseNonNegInt(
      draft.minStandaloneTesters,
      "Minimum standalone testers",
      1,
      20,
    );
    if (!minTestersCheck.ok) {
      setError(minTestersCheck.error);
      return;
    }

    const freeTesterCountCheck = parseNonNegInt(
      draft.freeTesterEvery15mlCount,
      "Free tester bottle threshold",
      1,
      20,
    );
    if (!freeTesterCountCheck.ok) {
      setError(freeTesterCountCheck.error);
      return;
    }

    const payload: Record<string, string | number | boolean | null> = {};

    if (bkashNormalized !== settings.bkashNumber) {
      payload.bkashNumber = bkashNormalized;
    }
    if (draft.bkashAccountType !== settings.bkashAccountType) {
      payload.bkashAccountType = draft.bkashAccountType;
    }
    if (nagadNormalized !== settings.nagadNumber) {
      payload.nagadNumber = nagadNormalized;
    }
    if (draft.nagadAccountType !== settings.nagadAccountType) {
      payload.nagadAccountType = draft.nagadAccountType;
    }
    if (insideCheck.value !== settings.deliveryInsideDhakaBdt) {
      payload.deliveryInsideDhakaBdt = insideCheck.value;
    }
    if (outsideCheck.value !== settings.deliveryOutsideDhakaBdt) {
      payload.deliveryOutsideDhakaBdt = outsideCheck.value;
    }
    if (
      draft.requireAdvanceOutsideDhaka !== settings.requireAdvanceOutsideDhaka
    ) {
      payload.requireAdvanceOutsideDhaka = draft.requireAdvanceOutsideDhaka;
    }
    if (bundle15Check.value !== settings.bundle3x15mlPriceBdt) {
      payload.bundle3x15mlPriceBdt = bundle15Check.value;
    }
    if (bundle30Check.value !== settings.bundle3x30mlPriceBdt) {
      payload.bundle3x30mlPriceBdt = bundle30Check.value;
    }
    if (minTestersCheck.value !== settings.minStandaloneTesters) {
      payload.minStandaloneTesters = minTestersCheck.value;
    }
    if (
      draft.freeTesterOn3x15mlEnabled !== settings.freeTesterOn3x15mlEnabled
    ) {
      payload.freeTesterOn3x15mlEnabled = draft.freeTesterOn3x15mlEnabled;
    }
    if (freeTesterCountCheck.value !== settings.freeTesterEvery15mlCount) {
      payload.freeTesterEvery15mlCount = freeTesterCountCheck.value;
    }
    if (
      draft.freeTesterAppliesToBundle !== settings.freeTesterAppliesToBundle
    ) {
      payload.freeTesterAppliesToBundle = draft.freeTesterAppliesToBundle;
    }

    if (Object.keys(payload).length === 0) {
      setSuccess("No changes to save.");
      return;
    }

    savingRef.current = true;
    setSaving(true);
    setError(null);
    setSuccess(null);

    try {
      const res = await fetch("/api/admin/settings", {
        method: "PATCH",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const body = (await res.json().catch(() => null)) as
        | AdminStoreSettingsResponse
        | { error?: string }
        | null;

      if (!res.ok) {
        const message =
          body && "error" in body && body.error
            ? body.error
            : "Could not save store settings.";
        throw new Error(message);
      }

      if (!body || !("settings" in body)) {
        throw new Error("Unexpected response from the server.");
      }

      setData(body);
      setDraft(toDraft(body.settings));
      setSuccess("Store settings updated and live on checkout.");
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Could not save store settings. Please try again.",
      );
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  const previewBkash = normalizeBangladeshPhone(draft.bkashNumber);
  const previewNagad = normalizeBangladeshPhone(draft.nagadNumber);
  const previewNoWalletsForAdvance =
    draft.requireAdvanceOutsideDhaka && !previewBkash && !previewNagad;

  return (
    <>
      <AdminPageHeader
        description="Configure bKash/Nagad receiving wallets, delivery charges, bundle prices, and free tester rules."
        title="Store Settings"
      />

      <form className="gd-form-stack" onSubmit={handleSubmit}>
        {error ? (
          <div className="gd-alert-error" role="alert">
            {error}
          </div>
        ) : null}

        {success ? (
          <div
            className="flex items-center gap-2 rounded-xl border p-3.5 text-xs font-semibold"
            role="status"
            style={{
              borderColor: "var(--gd-teal)",
              color: "var(--gd-teal)",
              background: "color-mix(in srgb, var(--gd-teal) 10%, transparent)",
            }}
          >
            <CheckCircle2 aria-hidden="true" className="size-4 shrink-0" />
            <span>{success}</span>
          </div>
        ) : null}

        <div className="gd-split-layout">
          {/* LEFT MAIN COLUMN */}
          <div className="gd-split-main">
            {/* 1. bKash & Nagad Receiving Wallets */}
            <section className="gd-panel">
              <div className="gd-panel-head">
                <div>
                  <h2 className="inline-flex items-center gap-1.5">
                    <Wallet aria-hidden="true" className="size-4" />
                    bKash &amp; Nagad Receiving Wallets
                  </h2>
                  <p>
                    Shown to shoppers on /checkout Step 2. Leave a wallet number
                    blank to disable that method online.
                  </p>
                </div>
              </div>

              <div className="gd-form-grid">
                <div className="gd-field">
                  <Label htmlFor="set-bkash-num">bKash receiving number</Label>
                  <Input
                    className="gd-input font-mono"
                    disabled={saving}
                    id="set-bkash-num"
                    inputMode="tel"
                    onChange={(e) => updateDraft("bkashNumber", e.target.value)}
                    placeholder="01XXXXXXXXX (blank = disabled)"
                    type="tel"
                    value={draft.bkashNumber}
                  />
                  <span className="gd-field-hint">
                    Normalized to 11-digit BD format (01XXXXXXXXX).
                  </span>
                </div>

                <div className="gd-field">
                  <Label htmlFor="set-bkash-type">bKash account type</Label>
                  <select
                    className="gd-filter w-full"
                    disabled={saving}
                    id="set-bkash-type"
                    onChange={(e) =>
                      updateDraft(
                        "bkashAccountType",
                        e.target.value as AdminWalletAccountType,
                      )
                    }
                    style={{ minBlockSize: "40px", paddingInline: "10px" }}
                    value={draft.bkashAccountType}
                  >
                    <option value="PERSONAL">
                      {WALLET_ACCOUNT_TYPE_LABELS.PERSONAL}
                    </option>
                    <option value="MERCHANT">
                      {WALLET_ACCOUNT_TYPE_LABELS.MERCHANT}
                    </option>
                    <option value="AGENT">
                      {WALLET_ACCOUNT_TYPE_LABELS.AGENT}
                    </option>
                  </select>
                </div>

                <div className="gd-field">
                  <Label htmlFor="set-nagad-num">Nagad receiving number</Label>
                  <Input
                    className="gd-input font-mono"
                    disabled={saving}
                    id="set-nagad-num"
                    inputMode="tel"
                    onChange={(e) => updateDraft("nagadNumber", e.target.value)}
                    placeholder="01XXXXXXXXX (blank = disabled)"
                    type="tel"
                    value={draft.nagadNumber}
                  />
                  <span className="gd-field-hint">
                    Normalized to 11-digit BD format (01XXXXXXXXX).
                  </span>
                </div>

                <div className="gd-field">
                  <Label htmlFor="set-nagad-type">Nagad account type</Label>
                  <select
                    className="gd-filter w-full"
                    disabled={saving}
                    id="set-nagad-type"
                    onChange={(e) =>
                      updateDraft(
                        "nagadAccountType",
                        e.target.value as AdminWalletAccountType,
                      )
                    }
                    style={{ minBlockSize: "40px", paddingInline: "10px" }}
                    value={draft.nagadAccountType}
                  >
                    <option value="PERSONAL">
                      {WALLET_ACCOUNT_TYPE_LABELS.PERSONAL}
                    </option>
                    <option value="MERCHANT">
                      {WALLET_ACCOUNT_TYPE_LABELS.MERCHANT}
                    </option>
                    <option value="AGENT">
                      {WALLET_ACCOUNT_TYPE_LABELS.AGENT}
                    </option>
                  </select>
                </div>
              </div>
            </section>

            {/* 2. Delivery & Advance Payment Rules */}
            <section className="gd-panel">
              <div className="gd-panel-head">
                <div>
                  <h2 className="inline-flex items-center gap-1.5">
                    <Truck aria-hidden="true" className="size-4" />
                    Delivery &amp; Advance Payment
                  </h2>
                  <p>
                    Server-enforced delivery fees for storefront checkout and
                    manual delivery orders.
                  </p>
                </div>
              </div>

              <div className="gd-form-grid">
                <div className="gd-field">
                  <Label htmlFor="set-inside-fee">Inside Dhaka (৳) *</Label>
                  <Input
                    className={NO_SPINNER_CLASS}
                    disabled={saving}
                    id="set-inside-fee"
                    inputMode="numeric"
                    min={0}
                    onChange={(e) =>
                      updateDraft("deliveryInsideDhakaBdt", e.target.value)
                    }
                    onWheel={(e) => e.currentTarget.blur()}
                    required
                    step={1}
                    type="number"
                    value={draft.deliveryInsideDhakaBdt}
                  />
                </div>

                <div className="gd-field">
                  <Label htmlFor="set-outside-fee">Outside Dhaka (৳) *</Label>
                  <Input
                    className={NO_SPINNER_CLASS}
                    disabled={saving}
                    id="set-outside-fee"
                    inputMode="numeric"
                    min={0}
                    onChange={(e) =>
                      updateDraft("deliveryOutsideDhakaBdt", e.target.value)
                    }
                    onWheel={(e) => e.currentTarget.blur()}
                    required
                    step={1}
                    type="number"
                    value={draft.deliveryOutsideDhakaBdt}
                  />
                </div>

                <div className="gd-field gd-field-full">
                  <label
                    className="gd-check-pill w-fit"
                    data-checked={draft.requireAdvanceOutsideDhaka}
                  >
                    <Checkbox
                      checked={draft.requireAdvanceOutsideDhaka}
                      disabled={saving}
                      onCheckedChange={(checked) =>
                        updateDraft(
                          "requireAdvanceOutsideDhaka",
                          checked === true,
                        )
                      }
                    />
                    <span>
                      Require delivery charge in advance for Outside Dhaka
                      orders
                    </span>
                  </label>
                </div>
              </div>
            </section>

            {/* 3. Bundles & Free Testers */}
            <section className="gd-panel">
              <div className="gd-panel-head">
                <div>
                  <h2 className="inline-flex items-center gap-1.5">
                    <Gift aria-hidden="true" className="size-4" />
                    Bundles &amp; Free Testers
                  </h2>
                  <p>
                    Pricing for Pick any 3 bundles and automatic 1.5 ml free
                    tester rules.
                  </p>
                </div>
              </div>

              <div className="gd-form-grid">
                <div className="gd-field">
                  <Label htmlFor="set-bundle-15">
                    Pick any 3 (15 ml) price (৳) *
                  </Label>
                  <Input
                    className={NO_SPINNER_CLASS}
                    disabled={saving}
                    id="set-bundle-15"
                    inputMode="numeric"
                    min={0}
                    onChange={(e) =>
                      updateDraft("bundle3x15mlPriceBdt", e.target.value)
                    }
                    onWheel={(e) => e.currentTarget.blur()}
                    required
                    step={1}
                    type="number"
                    value={draft.bundle3x15mlPriceBdt}
                  />
                </div>

                <div className="gd-field">
                  <Label htmlFor="set-bundle-30">
                    Pick any 3 (30 ml) price (৳) *
                  </Label>
                  <Input
                    className={NO_SPINNER_CLASS}
                    disabled={saving}
                    id="set-bundle-30"
                    inputMode="numeric"
                    min={0}
                    onChange={(e) =>
                      updateDraft("bundle3x30mlPriceBdt", e.target.value)
                    }
                    onWheel={(e) => e.currentTarget.blur()}
                    required
                    step={1}
                    type="number"
                    value={draft.bundle3x30mlPriceBdt}
                  />
                </div>

                <div className="gd-field">
                  <Label htmlFor="set-min-testers">
                    Min standalone testers (delivery) *
                  </Label>
                  <Input
                    className={NO_SPINNER_CLASS}
                    disabled={saving}
                    id="set-min-testers"
                    inputMode="numeric"
                    max={20}
                    min={1}
                    onChange={(e) =>
                      updateDraft("minStandaloneTesters", e.target.value)
                    }
                    onWheel={(e) => e.currentTarget.blur()}
                    required
                    step={1}
                    type="number"
                    value={draft.minStandaloneTesters}
                  />
                </div>

                <div className="gd-field">
                  <Label htmlFor="set-free-tester-count">
                    1 free 1.5 ml tester per N bottles of 15 ml *
                  </Label>
                  <Input
                    className={NO_SPINNER_CLASS}
                    disabled={saving}
                    id="set-free-tester-count"
                    inputMode="numeric"
                    max={20}
                    min={1}
                    onChange={(e) =>
                      updateDraft("freeTesterEvery15mlCount", e.target.value)
                    }
                    onWheel={(e) => e.currentTarget.blur()}
                    required
                    step={1}
                    type="number"
                    value={draft.freeTesterEvery15mlCount}
                  />
                </div>

                <div className="gd-field gd-field-full">
                  <div className="gd-check-grid">
                    <label
                      className="gd-check-pill"
                      data-checked={draft.freeTesterOn3x15mlEnabled}
                    >
                      <Checkbox
                        checked={draft.freeTesterOn3x15mlEnabled}
                        disabled={saving}
                        onCheckedChange={(checked) =>
                          updateDraft(
                            "freeTesterOn3x15mlEnabled",
                            checked === true,
                          )
                        }
                      />
                      <span>Enable free 1.5 ml tester reward</span>
                    </label>

                    <label
                      className="gd-check-pill"
                      data-checked={draft.freeTesterAppliesToBundle}
                    >
                      <Checkbox
                        checked={draft.freeTesterAppliesToBundle}
                        disabled={saving}
                        onCheckedChange={(checked) =>
                          updateDraft(
                            "freeTesterAppliesToBundle",
                            checked === true,
                          )
                        }
                      />
                      <span>Count Pick any 3 (15 ml) bundles toward free testers</span>
                    </label>
                  </div>
                </div>
              </div>

              <div
                className="mt-4 flex items-start gap-2 rounded-xl border p-3 text-xs"
                style={{
                  borderColor: "var(--gd-line)",
                  background: "var(--gd-inner)",
                  color: "var(--gd-muted)",
                }}
              >
                <Info aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                <span>
                  Delivery charge and bundle price edits apply to{" "}
                  <strong style={{ color: "var(--gd-ink)" }}>
                    new orders only
                  </strong>
                  . Existing orders keep their saved price and delivery
                  snapshots.
                </span>
              </div>
            </section>

            {/* 4. Settings Audit Log */}
            <section className="gd-panel">
              <div className="gd-panel-head">
                <div>
                  <h2 className="inline-flex items-center gap-1.5">
                    <History aria-hidden="true" className="size-4" />
                    Settings Audit Log
                  </h2>
                  <p>Recent owner updates to store settings.</p>
                </div>
              </div>

              {auditLogs.length === 0 ? (
                <p className="gd-empty">
                  No settings changes have been recorded yet.
                </p>
              ) : (
                <div className="gd-table-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>By</th>
                        <th>Changed fields</th>
                      </tr>
                    </thead>
                    <tbody>
                      {auditLogs.map((log) => {
                        const changedKeys =
                          log.afterData && typeof log.afterData === "object"
                            ? Object.keys(log.afterData)
                            : [];
                        return (
                          <tr key={log.id}>
                            <td style={{ color: "var(--gd-muted)" }}>
                              {formatDhakaDateTime(log.createdAt)}
                            </td>
                            <td className="font-semibold">
                              {log.actorName ?? "—"}
                            </td>
                            <td style={{ color: "var(--gd-muted)" }}>
                              {changedKeys.length > 0
                                ? changedKeys.join(", ")
                                : "—"}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>

          {/* RIGHT RAIL: Live Preview & Save */}
          <div className="gd-split-rail gd-split-rail-sticky">
            <section className="gd-panel">
              <div className="gd-panel-head">
                <div>
                  <h2>Checkout Preview</h2>
                  <p>How wallets and delivery appear on /checkout.</p>
                </div>
              </div>

              <div
                className="flex flex-col gap-2.5 rounded-xl border p-3 text-xs"
                style={{
                  borderColor: "var(--gd-line)",
                  background: "var(--gd-inner)",
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span style={{ color: "var(--gd-muted)" }}>bKash</span>
                  {previewBkash ? (
                    <span className="font-mono font-semibold">
                      {previewBkash} ({draft.bkashAccountType.toLowerCase()})
                    </span>
                  ) : (
                    <span className="gd-status" data-state="ochre">
                      <i />
                      Disabled
                    </span>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span style={{ color: "var(--gd-muted)" }}>Nagad</span>
                  {previewNagad ? (
                    <span className="font-mono font-semibold">
                      {previewNagad} ({draft.nagadAccountType.toLowerCase()})
                    </span>
                  ) : (
                    <span className="gd-status" data-state="ochre">
                      <i />
                      Disabled
                    </span>
                  )}
                </div>

                <div
                  className="flex items-center justify-between gap-2 border-t pt-2"
                  style={{ borderColor: "var(--gd-line)" }}
                >
                  <span style={{ color: "var(--gd-muted)" }}>Inside Dhaka</span>
                  <span className="font-semibold tabular-nums">
                    {formatAdminBdt(
                      Number.parseInt(draft.deliveryInsideDhakaBdt || "0", 10) ||
                        0,
                    )}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span style={{ color: "var(--gd-muted)" }}>Outside Dhaka</span>
                  <span className="font-semibold tabular-nums">
                    {formatAdminBdt(
                      Number.parseInt(
                        draft.deliveryOutsideDhakaBdt || "0",
                        10,
                      ) || 0,
                    )}
                  </span>
                </div>
              </div>

              {previewNoWalletsForAdvance ? (
                <div
                  className="mt-3 flex items-start gap-2 rounded-xl border p-3 text-xs font-medium"
                  role="alert"
                  style={{
                    borderColor: "var(--gd-ochre)",
                    color: "var(--gd-ochre)",
                    background:
                      "color-mix(in srgb, var(--gd-ochre) 10%, transparent)",
                  }}
                >
                  <AlertTriangle
                    aria-hidden="true"
                    className="mt-0.5 size-4 shrink-0"
                  />
                  <span>
                    Outside Dhaka advance payment is enabled, but both bKash and
                    Nagad are blank. Outside Dhaka shoppers will see an
                    unavailable notice until at least one wallet is added.
                  </span>
                </div>
              ) : null}

              <div
                className="mt-4 flex flex-col gap-1 border-t pt-3 text-[11px]"
                style={{
                  borderColor: "var(--gd-line)",
                  color: "var(--gd-muted)",
                }}
              >
                <span>
                  Last updated:{" "}
                  <strong style={{ color: "var(--gd-ink)" }}>
                    {settings.updatedAt
                      ? formatDhakaDateTime(settings.updatedAt)
                      : "Default settings"}
                  </strong>
                </span>
                <span>
                  Updated by:{" "}
                  <strong style={{ color: "var(--gd-ink)" }}>
                    {settings.updatedBy?.name ?? "—"}
                  </strong>
                </span>
              </div>

              <div className="mt-4 flex flex-col gap-2">
                <button
                  className="gd-primary w-full"
                  disabled={saving || !isDirty}
                  type="submit"
                >
                  {saving ? (
                    <Loader2 aria-hidden="true" className="animate-spin" />
                  ) : (
                    <Save aria-hidden="true" />
                  )}
                  {saving ? "Saving…" : "Save settings"}
                </button>

                {isDirty ? (
                  <button
                    className="gd-secondary w-full"
                    disabled={saving}
                    onClick={handleReset}
                    type="button"
                  >
                    <RotateCcw aria-hidden="true" />
                    Discard changes
                  </button>
                ) : null}
              </div>
            </section>
          </div>
        </div>
      </form>
    </>
  );
}
