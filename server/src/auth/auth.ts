import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { twoFactor } from "better-auth/plugins/two-factor";
import { env } from "../config/env.js";
import { prisma } from "../db/prisma.js";

const SEVEN_DAYS_SECONDS = 60 * 60 * 24 * 7;
const ONE_DAY_SECONDS = 60 * 60 * 24;
const TEN_MINUTES_SECONDS = 60 * 10;

const isProduction = env.NODE_ENV === "production";

export const auth = betterAuth({
  appName: "LA ESPERANZA",
  baseURL: env.BETTER_AUTH_URL,
  secret: env.BETTER_AUTH_SECRET,
  trustedOrigins: [env.CLIENT_ORIGIN],
  database: prismaAdapter(prisma, {
    provider: "postgresql",
  }),
  emailAndPassword: {
    enabled: true,
    disableSignUp: true,
    minPasswordLength: 12,
    maxPasswordLength: 128,
  },
  session: {
    expiresIn: SEVEN_DAYS_SECONDS,
    updateAge: ONE_DAY_SECONDS,
  },
  user: {
    additionalFields: {
      role: {
        type: "string",
        required: false,
        defaultValue: "MEMBER",
        input: false,
        returned: true,
      },
      isActive: {
        type: "boolean",
        required: false,
        defaultValue: true,
        input: false,
        returned: true,
      },
      phone: {
        type: "string",
        required: false,
        input: false,
        returned: true,
      },
    },
  },
  advanced: {
    useSecureCookies: isProduction,
    trustedProxyHeaders: env.TRUST_PROXY_HOPS > 0,
    ipAddress: {
      // Populated exclusively by Express from verified req.ip (never raw X-Forwarded-For).
      ipAddressHeaders: ["x-internal-client-ip"],
    },
    defaultCookieAttributes: {
      httpOnly: true,
      sameSite: "lax",
      secure: isProduction,
      path: "/",
    },
  },
  // Failed-attempt rate limiting is enforced via express-rate-limit behind
  // Express's trust proxy setting; Better Auth per-account 2FA lockout also remains enabled.
  rateLimit: {
    enabled: false,
  },
  plugins: [
    twoFactor({
      issuer: "LA ESPERANZA",
      skipVerificationOnEnable: false,
      twoFactorCookieMaxAge: TEN_MINUTES_SECONDS,
      accountLockout: {
        enabled: true,
        maxFailedAttempts: 5,
        durationSeconds: TEN_MINUTES_SECONDS,
      },
    }),
  ],
  hooks: {
    before: createAuthMiddleware(async (ctx) => {
      if (ctx.path.startsWith("/sign-up")) {
        throw new APIError("FORBIDDEN", {
          code: "SIGN_UP_DISABLED",
          message: "Public sign-up is disabled",
        });
      }

      if (
        ctx.path === "/two-factor/send-otp" ||
        ctx.path === "/two-factor/verify-otp"
      ) {
        throw new APIError("FORBIDDEN", {
          code: "OTP_METHOD_DISABLED",
          message: "Only authenticator app and backup codes are enabled",
        });
      }

      if (ctx.path === "/two-factor/enable") {
        const body = ctx.body as { method?: unknown } | undefined;
        if (body?.method !== undefined && body.method !== "totp") {
          throw new APIError("BAD_REQUEST", {
            code: "TOTP_REQUIRED",
            message: "Two-factor setup must use an authenticator app (TOTP)",
          });
        }
      }

      if (
        ctx.path === "/two-factor/verify-totp" ||
        ctx.path === "/two-factor/verify-backup-code"
      ) {
        const body = ctx.body as { trustDevice?: unknown } | undefined;
        if (body?.trustDevice === true) {
          throw new APIError("BAD_REQUEST", {
            code: "TRUSTED_DEVICE_NOT_ALLOWED",
            message:
              "Trusted devices are not allowed to skip two-factor authentication",
          });
        }
      }
    }),
  },
  databaseHooks: {
    user: {
      update: {
        before: async (data, ctx) => {
          if (data.twoFactorEnabled === false && ctx?.context.session?.user.id) {
            const existing = await prisma.user.findUnique({
              where: { id: ctx.context.session.user.id },
              select: { role: true },
            });
            if (existing?.role === "OWNER") {
              throw new APIError("FORBIDDEN", {
                code: "TWO_FACTOR_REQUIRED_FOR_OWNER",
                message:
                  "Two-factor authentication cannot be disabled for Owner accounts",
              });
            }
          }
          return { data };
        },
      },
    },
    session: {
      create: {
        before: async (session) => {
          const user = await prisma.user.findUnique({
            where: { id: session.userId },
            select: { isActive: true },
          });

          if (!user || !user.isActive) {
            throw new APIError("FORBIDDEN", {
              code: "ACCOUNT_INACTIVE",
              message: "Account is inactive",
            });
          }

          return { data: session };
        },
      },
    },
    verification: {
      create: {
        before: async (verification) => {
          if (verification.identifier.startsWith("trust-device-")) {
            const user = await prisma.user.findUnique({
              where: { id: verification.value },
              select: { role: true },
            });
            if (user?.role === "OWNER") {
              throw new APIError("FORBIDDEN", {
                code: "TRUSTED_DEVICE_NOT_ALLOWED",
                message: "Trusted devices are not allowed for Owner accounts",
              });
            }
          }

          return { data: verification };
        },
      },
    },
  },
});
