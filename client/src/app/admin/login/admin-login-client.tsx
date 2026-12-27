"use client";

import AuthForm, {
  type AuthFormFieldErrors,
  type AuthFormStatus,
  type AuthFormValues,
} from "@/components/auth-form";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

interface SignInResponse {
  twoFactorRedirect?: boolean;
  code?: string;
  error?: string;
  message?: string;
}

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

interface NextStepNotice {
  title: string;
  message: string;
}

async function parseJsonSafely<T>(response: Response): Promise<T | null> {
  try {
    return (await response.json()) as T;
  } catch {
    return null;
  }
}

export default function AdminLoginClient() {
  const router = useRouter();
  const [status, setStatus] = useState<AuthFormStatus>("idle");
  const [error, setError] = useState<string | undefined>(undefined);
  const [fieldErrors, setFieldErrors] = useState<
    AuthFormFieldErrors | undefined
  >(undefined);
  const [notice, setNotice] = useState<NextStepNotice | null>(null);
  const noticeRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (notice) {
      noticeRef.current?.focus();
    }
  }, [notice]);

  const handleSubmit = async (values: AuthFormValues) => {
    const trimmedEmail = values.email.trim();
    const nextFieldErrors: AuthFormFieldErrors = {};

    if (!trimmedEmail) {
      nextFieldErrors.email = "Enter your email address.";
    }
    if (!values.password) {
      nextFieldErrors.password = "Enter your password.";
    }

    if (nextFieldErrors.email || nextFieldErrors.password) {
      setFieldErrors(nextFieldErrors);
      setError("Please check the highlighted fields.");
      setStatus("error");
      return;
    }

    setStatus("submitting");
    setError(undefined);
    setFieldErrors(undefined);
    setNotice(null);

    try {
      const signInRes = await fetch("/api/auth/sign-in/email", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          email: trimmedEmail,
          password: values.password,
        }),
      });

      const signInData = await parseJsonSafely<SignInResponse>(signInRes);

      if (!signInRes.ok) {
        if (signInRes.status === 429) {
          setError(
            signInData?.error ??
              "Too many failed login attempts. Please wait and try again.",
          );
        } else if (signInRes.status === 401) {
          setError("Invalid email or password.");
        } else if (
          signInRes.status === 403 &&
          signInData?.code === "ACCOUNT_INACTIVE"
        ) {
          setError("This account is inactive. Contact an Owner.");
        } else {
          setError("Unable to sign in right now. Please try again.");
        }
        setStatus("error");
        return;
      }

      if (signInData?.twoFactorRedirect) {
        setStatus("success");
        router.push("/admin/two-factor");
        return;
      }

      const meRes = await fetch("/api/admin/me", {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store",
      });

      const meData = await parseJsonSafely<AdminMeResponse>(meRes);

      if (
        meRes.status === 403 &&
        meData?.code === "TWO_FACTOR_SETUP_REQUIRED"
      ) {
        setStatus("success");
        router.push("/admin/setup-2fa");
        return;
      }

      if (!meRes.ok) {
        await fetch("/api/auth/sign-out", {
          method: "POST",
          credentials: "same-origin",
          cache: "no-store",
        }).catch(() => undefined);

        setError(
          meData?.code === "ACCOUNT_INACTIVE"
            ? "This account is inactive. Contact an Owner."
            : "Owner access is required for admin sign-in.",
        );
        setStatus("error");
        return;
      }

      setNotice({
        title: "Signed in",
        message: "Owner session verified. Admin dashboard screen is not connected yet.",
      });
      setStatus("success");
    } catch {
      setError("Network error. Please check your connection and try again.");
      setStatus("error");
    }
  };

  return (
    <AuthForm
      description="Sign in with your Owner email and password."
      error={error}
      fieldErrors={fieldErrors}
      footer={
        notice ? (
          <div
            className="mt-4 rounded-lg border border-accent bg-secondary/60 px-4 py-3 font-sans text-foreground text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
            ref={noticeRef}
            role="status"
            tabIndex={-1}
          >
            <p className="font-semibold text-foreground">{notice.title}</p>
            <p className="mt-1 text-muted-foreground">{notice.message}</p>
          </div>
        ) : null
      }
      heading="LA ESPERANZA Admin"
      mode="sign-in"
      onSubmit={handleSubmit}
      providers={[]}
      revealPasswordOnValidEmail={true}
      showMagicLink={false}
      status={status}
    />
  );
}
