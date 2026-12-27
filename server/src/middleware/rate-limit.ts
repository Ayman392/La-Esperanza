import {
  rateLimit,
  type RateLimitRequestHandler,
} from "express-rate-limit";

const FIFTEEN_MINUTES_MS = 15 * 60 * 1000;
const TEN_MINUTES_MS = 10 * 60 * 1000;

export interface AuthRateLimiters {
  loginIpRateLimiter: RateLimitRequestHandler;
  loginEmailRateLimiter: RateLimitRequestHandler;
  twoFactorRateLimiter: RateLimitRequestHandler;
}

const LOGIN_RATE_LIMIT_MESSAGE = {
  error: "Too many failed login attempts. Please try again later.",
  code: "RATE_LIMIT_EXCEEDED",
};

const TWO_FACTOR_RATE_LIMIT_MESSAGE = {
  error: "Too many failed verification attempts. Please try again later.",
  code: "RATE_LIMIT_EXCEEDED",
};

function extractNormalizedEmailKey(body: unknown, fallbackIp: string): string {
  if (typeof body === "object" && body !== null && "email" in body) {
    const rawEmail = (body as { email?: unknown }).email;
    if (typeof rawEmail === "string") {
      const normalized = rawEmail.trim().toLowerCase();
      if (normalized.length > 0) {
        return `email:${normalized}`;
      }
    }
  }
  return `ip-fallback:${fallbackIp}`;
}

export function createAuthRateLimiters(): AuthRateLimiters {
  // 5 failed login attempts per 15 min per verified client IP
  const loginIpRateLimiter = rateLimit({
    windowMs: FIFTEEN_MINUTES_MS,
    limit: 5,
    skipSuccessfulRequests: true,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: LOGIN_RATE_LIMIT_MESSAGE,
  });

  // 10 failed login attempts per 15 min per normalized email (same response for unknown emails)
  const loginEmailRateLimiter = rateLimit({
    windowMs: FIFTEEN_MINUTES_MS,
    limit: 10,
    skipSuccessfulRequests: true,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    keyGenerator: (req) => extractNormalizedEmailKey(req.body, req.ip ?? "unknown"),
    validate: { keyGeneratorIpFallback: false },
    message: LOGIN_RATE_LIMIT_MESSAGE,
  });

  // 5 failed 2FA attempts per 10 min per verified client IP
  const twoFactorRateLimiter = rateLimit({
    windowMs: TEN_MINUTES_MS,
    limit: 5,
    skipSuccessfulRequests: true,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: TWO_FACTOR_RATE_LIMIT_MESSAGE,
  });

  return {
    loginIpRateLimiter,
    loginEmailRateLimiter,
    twoFactorRateLimiter,
  };
}
