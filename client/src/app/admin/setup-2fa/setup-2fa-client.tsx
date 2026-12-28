"use client";

import SmoothButton from "@/components/smooth-button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  InputOTP,
  InputOTPGroup,
  InputOTPSlot,
} from "@/components/ui/input-otp";
import { REGEXP_ONLY_DIGITS } from "input-otp";
import { Check, Copy, Eye, EyeOff } from "lucide-react";
import { useRouter } from "next/navigation";
import { QRCodeSVG } from "qrcode.react";
import type { FormEvent } from "react";
import { useEffect, useId, useRef, useState } from "react";

interface AdminMeResponse {
  code?: string;
  error?: string;
  user?: {
    id: string;
    name: string;
    email: string;
    role: string;
    twoFactorEnabled: boolean;
  };
}

interface EnableTwoFactorResponse {
  totpURI?: string;
  backupCodes?: string[];
  code?: string;
  error?: string;
  message?: string;
}

interface VerifyTwoFactorResponse {
  code?: string;
  error?: string;
  message?: string;
}

type SetupStage =
  | "checking"
  | "confirm-password"
  | "enroll-and-verify"
  | "already-enabled"
  | "complete";

async function parseJsonSafely<T>(response: Response): Promise<T | null> {
  try {
    return (await response.json()) as T;
  } catch {
    return null;
  }
}

function extractManualSecret(totpUri: string): string {
  try {
    const parsed = new URL(totpUri);
    const raw = parsed.searchParams.get("secret") ?? "";
    return raw.replace(/\s+/g, "").toUpperCase();
  } catch {
    return "";
  }
}

function formatSecretGroups(secret: string): string {
  return secret.replace(/(.{4})(?=.)/g, "$1 ");
}

export default function SetupTwoFactorClient() {
  const router = useRouter();
  const uid = useId();
  const errorRef = useRef<HTMLDivElement>(null);

  const [stage, setStage] = useState<SetupStage>("checking");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  // Kept in memory only during active setup; cleared on completion, restart, or sign-out.
  const [totpUri, setTotpUri] = useState("");
  const [manualSecret, setManualSecret] = useState("");
  const [backupCodes, setBackupCodes] = useState<string[]>([]);
  const [savedBackupCodes, setSavedBackupCodes] = useState(false);
  const [totpCode, setTotpCode] = useState("");

  const [copiedKey, setCopiedKey] = useState(false);
  const [copiedBackups, setCopiedBackups] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const passwordId = `${uid}-password`;
  const checkboxId = `${uid}-saved-backups`;
  const otpId = `${uid}-totp-code`;

  useEffect(() => {
    if (error) {
      errorRef.current?.focus();
    }
  }, [error]);

  useEffect(() => {
    let cancelled = false;

    async function checkSession() {
      try {
        const res = await fetch("/api/admin/me", {
          method: "GET",
          credentials: "same-origin",
          cache: "no-store",
        });

        if (cancelled) return;

        if (res.status === 401) {
          router.replace("/admin/login");
          return;
        }

        const data = await parseJsonSafely<AdminMeResponse>(res);
        if (cancelled) return;

        if (res.ok && data?.user?.twoFactorEnabled) {
          router.replace("/admin");
          return;
        }

        if (res.status === 403 && data?.code === "TWO_FACTOR_SETUP_REQUIRED") {
          setStage("confirm-password");
          return;
        }

        await fetch("/api/auth/sign-out", {
          method: "POST",
          credentials: "same-origin",
          cache: "no-store",
        }).catch(() => undefined);

        if (!cancelled) {
          router.replace("/admin/login");
        }
      } catch {
        if (!cancelled) {
          setError("Unable to verify your session. Please sign in again.");
          setStage("confirm-password");
        }
      }
    }

    void checkSession();

    return () => {
      cancelled = true;
    };
  }, [router]);

  const clearSetupSecrets = () => {
    setPassword("");
    setTotpUri("");
    setManualSecret("");
    setBackupCodes([]);
    setSavedBackupCodes(false);
    setTotpCode("");
    setCopiedKey(false);
    setCopiedBackups(false);
  };

  const handleSignOut = async () => {
    setIsSubmitting(true);
    clearSetupSecrets();
    try {
      await fetch("/api/auth/sign-out", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
      });
    } finally {
      router.replace("/admin/login");
    }
  };

  const handleRestartSetup = () => {
    clearSetupSecrets();
    setError(null);
    setStage("confirm-password");
  };

  const handlePasswordSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSubmitting) return;

    if (!password) {
      setError("Enter your password to begin two-factor setup.");
      return;
    }

    setIsSubmitting(true);
    setError(null);

    try {
      const res = await fetch("/api/auth/two-factor/enable", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          password,
          method: "totp",
        }),
      });

      const data = await parseJsonSafely<EnableTwoFactorResponse>(res);
      setPassword("");

      if (!res.ok) {
        if (res.status === 429) {
          setError(
            data?.error ??
              "Too many attempts. Please wait a few minutes and try again.",
          );
        } else if (res.status === 401) {
          router.replace("/admin/login");
          return;
        } else if (res.status === 400) {
          setError("Incorrect password. Please try again.");
        } else {
          setError("Could not start two-factor setup. Please try again.");
        }
        return;
      }

      if (!data?.totpURI || !Array.isArray(data.backupCodes)) {
        setError("Unexpected server response. Please try starting setup again.");
        return;
      }

      setTotpUri(data.totpURI);
      setManualSecret(extractManualSecret(data.totpURI));
      setBackupCodes(data.backupCodes);
      setSavedBackupCodes(false);
      setTotpCode("");
      setStage("enroll-and-verify");
    } catch {
      setPassword("");
      setError("Network error. Please check your connection and try again.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCopyManualKey = async () => {
    if (!manualSecret) return;
    try {
      await navigator.clipboard.writeText(manualSecret);
      setCopiedKey(true);
      window.setTimeout(() => setCopiedKey(false), 2000);
    } catch {
      setError("Clipboard access was blocked. Copy the manual key directly.");
    }
  };

  const handleCopyBackupCodes = async () => {
    if (backupCodes.length === 0) return;
    try {
      await navigator.clipboard.writeText(backupCodes.join("\n"));
      setCopiedBackups(true);
      window.setTimeout(() => setCopiedBackups(false), 2000);
    } catch {
      setError("Clipboard access was blocked. Write down your backup codes manually.");
    }
  };

  const handleVerifySubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSubmitting) return;

    if (!savedBackupCodes) {
      setError("Confirm that you have saved your backup codes before continuing.");
      return;
    }

    if (totpCode.length !== 6) {
      setError("Enter the 6-digit code from your authenticator app.");
      return;
    }

    setIsSubmitting(true);
    setError(null);

    try {
      const res = await fetch("/api/auth/two-factor/verify-totp", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          code: totpCode,
        }),
      });

      const data = await parseJsonSafely<VerifyTwoFactorResponse>(res);

      if (!res.ok) {
        if (res.status === 429) {
          setError(
            data?.error ??
              "Too many failed verification attempts. Please wait and try again.",
          );
        } else if (res.status === 400 || res.status === 401) {
          setError("Invalid or expired 6-digit code. Check your authenticator app and try again.");
        } else {
          setError("Verification failed. Please try again.");
        }
        setTotpCode("");
        return;
      }

      const meRes = await fetch("/api/admin/me", {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store",
      });

      clearSetupSecrets();

      if (!meRes.ok) {
        setError("Two-factor verified, but admin session check failed. Please sign in again.");
        router.replace("/admin/login");
        return;
      }

      setStage("complete");
      router.replace("/admin");
    } catch {
      setError("Network error. Please check your connection and try again.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Card className="w-full max-w-md border-accent bg-background py-6 text-foreground shadow-sm sm:py-8">
      <CardHeader className="px-6 sm:px-8">
        <CardTitle className="font-serif text-xl font-semibold text-foreground">
          <h1>Set Up Two-Factor Authentication</h1>
        </CardTitle>
        <CardDescription className="font-sans text-sm text-muted-foreground">
          {stage === "checking" && "Checking your Owner session…"}
          {stage === "confirm-password" &&
            "Confirm your password to generate your authenticator QR code and backup codes."}
          {stage === "enroll-and-verify" &&
            "Scan the QR code in your authenticator app, save your backup codes, and enter a 6-digit code."}
          {stage === "already-enabled" &&
            "Two-factor authentication is already active on this Owner account."}
          {stage === "complete" &&
            "Two-factor authentication is now enabled and verified for your Owner account."}
        </CardDescription>
      </CardHeader>

      <CardContent className="px-6 sm:px-8">
        {error ? (
          <div
            className="mb-4 rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 font-sans text-destructive text-sm"
            ref={errorRef}
            role="alert"
            tabIndex={-1}
          >
            {error}
          </div>
        ) : null}

        {stage === "checking" ? (
          <p className="font-sans text-sm text-muted-foreground" role="status">
            Loading setup…
          </p>
        ) : null}

        {stage === "confirm-password" ? (
          <form
            className="grid gap-4"
            method="post"
            onSubmit={handlePasswordSubmit}
          >
            <div className="grid gap-1.5">
              <label
                className="font-sans font-medium text-foreground text-sm"
                htmlFor={passwordId}
              >
                Owner Password
              </label>
              <div className="relative">
                <input
                  autoComplete="current-password"
                  className="min-h-[44px] w-full rounded-lg border border-accent bg-background px-3 pr-11 font-sans text-foreground text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                  disabled={isSubmitting}
                  id={passwordId}
                  name="password"
                  onChange={(event) => setPassword(event.target.value)}
                  required
                  type={showPassword ? "text" : "password"}
                  value={password}
                />
                <SmoothButton
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  aria-pressed={showPassword}
                  className="absolute top-1/2 right-1 -translate-y-1/2 rounded-full text-muted-foreground hover:text-foreground [&_svg]:size-4"
                  disabled={isSubmitting}
                  onClick={() => setShowPassword((value) => !value)}
                  size="icon"
                  type="button"
                  variant="ghost"
                >
                  {showPassword ? (
                    <EyeOff aria-hidden="true" />
                  ) : (
                    <Eye aria-hidden="true" />
                  )}
                </SmoothButton>
              </div>
            </div>

            <SmoothButton
              aria-busy={isSubmitting}
              className="mt-1 w-full font-sans font-semibold text-sm"
              disabled={isSubmitting}
              size="lg"
              type="submit"
              variant="default"
            >
              {isSubmitting ? "Generating setup…" : "Continue"}
            </SmoothButton>

            <SmoothButton
              className="w-full font-sans text-sm"
              disabled={isSubmitting}
              onClick={handleSignOut}
              size="default"
              type="button"
              variant="ghost"
            >
              Sign out
            </SmoothButton>
          </form>
        ) : null}

        {stage === "enroll-and-verify" ? (
          <div className="grid gap-5">
            {/* Step 1: Local SVG QR Code */}
            <div className="grid gap-2">
              <p className="font-sans font-medium text-foreground text-sm">
                1. Scan with your authenticator app
              </p>
              <div className="flex justify-center rounded-lg border border-accent bg-background p-4">
                <QRCodeSVG
                  aria-label="Authenticator app QR code"
                  bgColor="var(--brand-ivory)"
                  fgColor="var(--brand-brown)"
                  level="M"
                  marginSize={2}
                  size={184}
                  value={totpUri}
                />
              </div>
            </div>

            {/* Step 2: Manual key */}
            <div className="grid gap-2">
              <div className="flex items-center justify-between gap-2">
                <p className="font-sans font-medium text-foreground text-sm">
                  Manual setup key
                </p>
                <SmoothButton
                  className="h-8 px-3 font-sans text-xs"
                  onClick={handleCopyManualKey}
                  size="sm"
                  type="button"
                  variant="outline"
                >
                  {copiedKey ? (
                    <>
                      <Check aria-hidden="true" className="size-3.5" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy aria-hidden="true" className="size-3.5" />
                      Copy key
                    </>
                  )}
                </SmoothButton>
              </div>
              <p className="break-all rounded-lg border border-accent bg-secondary/60 px-3 py-2 font-mono text-foreground text-xs">
                {formatSecretGroups(manualSecret)}
              </p>
            </div>

            {/* Step 3: One-time backup codes */}
            <div className="grid gap-2">
              <div className="flex items-center justify-between gap-2">
                <p className="font-sans font-medium text-foreground text-sm">
                  2. Save your backup codes
                </p>
                <SmoothButton
                  className="h-8 px-3 font-sans text-xs"
                  onClick={handleCopyBackupCodes}
                  size="sm"
                  type="button"
                  variant="outline"
                >
                  {copiedBackups ? (
                    <>
                      <Check aria-hidden="true" className="size-3.5" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy aria-hidden="true" className="size-3.5" />
                      Copy codes
                    </>
                  )}
                </SmoothButton>
              </div>
              <p className="font-sans text-muted-foreground text-xs">
                These codes are shown only once. Store them somewhere safe offline.
              </p>
              <ul className="grid grid-cols-2 gap-2 rounded-lg border border-accent bg-secondary/60 p-3 font-mono text-foreground text-xs">
                {backupCodes.map((code) => (
                  <li className="text-center" key={code}>
                    {code}
                  </li>
                ))}
              </ul>

              <label
                className="mt-1 flex cursor-pointer items-start gap-2.5 font-sans text-foreground text-sm"
                htmlFor={checkboxId}
              >
                <input
                  checked={savedBackupCodes}
                  className="mt-0.5 size-4 shrink-0 rounded border border-accent accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                  disabled={isSubmitting}
                  id={checkboxId}
                  onChange={(event) => setSavedBackupCodes(event.target.checked)}
                  type="checkbox"
                />
                <span>I saved my backup codes in a safe place</span>
              </label>
            </div>

            {/* Step 4: Verify 6-digit code */}
            <form
              className="grid gap-4"
              method="post"
              onSubmit={handleVerifySubmit}
            >
              <div className="grid gap-2">
                <label
                  className="font-sans font-medium text-foreground text-sm"
                  htmlFor={otpId}
                >
                  3. Enter the 6-digit code from your app
                </label>
                <div className="flex justify-center">
                  <InputOTP
                    autoComplete="one-time-code"
                    disabled={isSubmitting}
                    id={otpId}
                    inputMode="numeric"
                    maxLength={6}
                    name="code"
                    onChange={(value) => setTotpCode(value)}
                    pattern={REGEXP_ONLY_DIGITS}
                    value={totpCode}
                  >
                    <InputOTPGroup>
                      <InputOTPSlot index={0} />
                      <InputOTPSlot index={1} />
                      <InputOTPSlot index={2} />
                      <InputOTPSlot index={3} />
                      <InputOTPSlot index={4} />
                      <InputOTPSlot index={5} />
                    </InputOTPGroup>
                  </InputOTP>
                </div>
              </div>

              <SmoothButton
                aria-busy={isSubmitting}
                className="w-full font-sans font-semibold text-sm"
                disabled={
                  isSubmitting || !savedBackupCodes || totpCode.length !== 6
                }
                size="lg"
                type="submit"
                variant="default"
              >
                {isSubmitting ? "Verifying…" : "Verify and enable 2FA"}
              </SmoothButton>

              <div className="flex items-center justify-between gap-2">
                <SmoothButton
                  className="font-sans text-sm"
                  disabled={isSubmitting}
                  onClick={handleRestartSetup}
                  size="sm"
                  type="button"
                  variant="ghost"
                >
                  Start over
                </SmoothButton>
                <SmoothButton
                  className="font-sans text-sm"
                  disabled={isSubmitting}
                  onClick={handleSignOut}
                  size="sm"
                  type="button"
                  variant="ghost"
                >
                  Sign out
                </SmoothButton>
              </div>
            </form>
          </div>
        ) : null}

        {stage === "already-enabled" || stage === "complete" ? (
          <div className="grid gap-4">
            <div
              className="rounded-lg border border-accent bg-secondary/60 px-4 py-3 font-sans text-foreground text-sm"
              role="status"
            >
              <p className="font-semibold text-foreground">
                {stage === "complete"
                  ? "Two-factor authentication enabled"
                  : "Two-factor authentication active"}
              </p>
              <p className="mt-1 text-muted-foreground">
                Your Owner session is verified. The admin dashboard screen is not connected yet.
              </p>
            </div>
            <SmoothButton
              className="w-full font-sans text-sm"
              disabled={isSubmitting}
              onClick={handleSignOut}
              size="default"
              type="button"
              variant="outline"
            >
              Sign out
            </SmoothButton>
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}
