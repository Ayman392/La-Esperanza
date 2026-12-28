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
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { FormEvent } from "react";
import { useEffect, useId, useRef, useState } from "react";

interface VerifyResponse {
  code?: string;
  error?: string;
  message?: string;
}

type VerifyMode = "totp" | "backup";

async function parseJsonSafely<T>(response: Response): Promise<T | null> {
  try {
    return (await response.json()) as T;
  } catch {
    return null;
  }
}

export default function TwoFactorClient() {
  const router = useRouter();
  const uid = useId();
  const errorRef = useRef<HTMLDivElement>(null);

  const [mode, setMode] = useState<VerifyMode>("totp");
  const [totpCode, setTotpCode] = useState("");
  const [backupCode, setBackupCode] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [verified, setVerified] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const otpId = `${uid}-otp`;
  const backupId = `${uid}-backup`;

  useEffect(() => {
    if (error) {
      errorRef.current?.focus();
    }
  }, [error]);

  const handleToggleMode = () => {
    setError(null);
    setTotpCode("");
    setBackupCode("");
    setMode((current) => (current === "totp" ? "backup" : "totp"));
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSubmitting || verified) return;

    const endpoint =
      mode === "totp"
        ? "/api/auth/two-factor/verify-totp"
        : "/api/auth/two-factor/verify-backup-code";
    const trimmedCode =
      mode === "totp" ? totpCode.trim() : backupCode.trim();

    if (mode === "totp" && trimmedCode.length !== 6) {
      setError("Enter the 6-digit code from your authenticator app.");
      return;
    }

    if (mode === "backup" && trimmedCode.length === 0) {
      setError("Enter one of your backup codes.");
      return;
    }

    setIsSubmitting(true);
    setError(null);

    try {
      const res = await fetch(endpoint, {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          code: trimmedCode,
        }),
      });

      const data = await parseJsonSafely<VerifyResponse>(res);

      if (!res.ok) {
        if (res.status === 429) {
          setError(
            data?.error ??
              "Too many failed verification attempts. Please wait and try again.",
          );
        } else if (data?.code === "INVALID_TWO_FACTOR_COOKIE") {
          setError(
            "Your verification session expired. Return to sign in and try again.",
          );
        } else if (res.status === 400 || res.status === 401) {
          setError(
            mode === "totp"
              ? "Invalid or expired 6-digit code. Please try again."
              : "Invalid or already used backup code. Please try again.",
          );
        } else {
          setError("Unable to verify code right now. Please try again.");
        }
        setTotpCode("");
        setBackupCode("");
        return;
      }

      const meRes = await fetch("/api/admin/me", {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store",
      });

      setTotpCode("");
      setBackupCode("");

      if (!meRes.ok) {
        setError(
          "Code accepted, but Owner admin access could not be confirmed. Return to sign in.",
        );
        return;
      }

      setVerified(true);
      router.replace("/admin");
    } catch {
      setError("Network error. Please check your connection and try again.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Card className="w-full max-w-sm border-accent bg-background py-6 text-foreground shadow-sm sm:py-8">
      <CardHeader className="px-6 sm:px-8">
        <CardTitle className="font-serif text-xl font-semibold text-foreground">
          <h1>Two-Factor Verification</h1>
        </CardTitle>
        <CardDescription className="font-sans text-sm text-muted-foreground">
          {verified
            ? "Your Owner session is verified."
            : mode === "totp"
              ? "Enter the 6-digit code from your authenticator app."
              : "Enter one of your single-use backup codes."}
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

        {verified ? (
          <div
            className="rounded-lg border border-accent bg-secondary/60 px-4 py-3 font-sans text-foreground text-sm"
            role="status"
          >
            <p className="font-semibold text-foreground">Signed in</p>
            <p className="mt-1 text-muted-foreground">
              Owner session verified. The admin dashboard screen is not connected yet.
            </p>
          </div>
        ) : (
          <form className="grid gap-4" method="post" onSubmit={handleSubmit}>
            {mode === "totp" ? (
              <div className="grid gap-2">
                <label
                  className="font-sans font-medium text-foreground text-sm"
                  htmlFor={otpId}
                >
                  6-digit code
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
            ) : (
              <div className="grid gap-1.5">
                <label
                  className="font-sans font-medium text-foreground text-sm"
                  htmlFor={backupId}
                >
                  Backup code
                </label>
                <input
                  autoComplete="off"
                  className="min-h-[44px] w-full rounded-lg border border-accent bg-background px-3 font-mono text-foreground text-sm outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                  disabled={isSubmitting}
                  id={backupId}
                  name="backupCode"
                  onChange={(event) => setBackupCode(event.target.value)}
                  required
                  spellCheck={false}
                  type="text"
                  value={backupCode}
                />
              </div>
            )}

            <SmoothButton
              aria-busy={isSubmitting}
              className="mt-1 w-full font-sans font-semibold text-sm"
              disabled={
                isSubmitting ||
                (mode === "totp"
                  ? totpCode.length !== 6
                  : backupCode.trim().length === 0)
              }
              size="lg"
              type="submit"
              variant="default"
            >
              {isSubmitting ? "Verifying…" : "Verify"}
            </SmoothButton>

            <div className="flex flex-col items-center gap-2 pt-1">
              <SmoothButton
                className="font-sans text-sm"
                disabled={isSubmitting}
                onClick={handleToggleMode}
                size="sm"
                type="button"
                variant="link"
              >
                {mode === "totp"
                  ? "Use a backup code instead"
                  : "Use authenticator app code instead"}
              </SmoothButton>
              <Link
                className="font-sans text-muted-foreground text-sm underline-offset-4 hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                href="/admin/login"
              >
                Back to sign in
              </Link>
            </div>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
