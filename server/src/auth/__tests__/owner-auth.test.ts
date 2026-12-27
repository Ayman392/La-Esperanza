import { createHmac, randomUUID } from "node:crypto";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { configureTestDatabaseEnv } from "./test-env.js";

// Must execute BEFORE importing prisma / auth / app so Prisma binds strictly to TEST_DATABASE_URL
configureTestDatabaseEnv();

const { hashPassword } = await import("better-auth/crypto");
const { createApp } = await import("../../app.js");
const { resetOwnerAccount } = await import("../owner-admin.js");
const { disconnectPrisma, prisma } = await import("../../db/prisma.js");

const TEST_ORIGIN = process.env.CLIENT_ORIGIN ?? "http://localhost:3000";
const TEST_PASSWORD = "Strong-Owner-Passphrase-2026!";

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

function decodeBase32(encoded: string): Buffer {
  const clean = encoded.toUpperCase().replace(/=+$/, "").replace(/\s+/g, "");
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];

  for (const ch of clean) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) {
      throw new Error(`Invalid base32 character: ${ch}`);
    }
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }

  return Buffer.from(bytes);
}

function generateTotpCode(totpUri: string): string {
  const parsed = new URL(totpUri);
  const secret = parsed.searchParams.get("secret");
  if (!secret) {
    throw new Error("TOTP URI missing secret parameter");
  }

  const key = decodeBase32(secret);
  const counter = Math.floor(Date.now() / 1000 / 30);
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeBigUInt64BE(BigInt(counter));

  const digest = createHmac("sha1", key).update(counterBuf).digest();
  const offset = (digest[digest.length - 1] ?? 0) & 0x0f;
  const binary =
    (((digest[offset] ?? 0) & 0x7f) << 24) |
    (((digest[offset + 1] ?? 0) & 0xff) << 16) |
    (((digest[offset + 2] ?? 0) & 0xff) << 8) |
    ((digest[offset + 3] ?? 0) & 0xff);

  return String(binary % 1_000_000).padStart(6, "0");
}

function extractSetCookies(res: request.Response): string[] {
  const header = res.headers["set-cookie"];
  if (!header) return [];
  return Array.isArray(header) ? header : [header];
}

function toCookieHeader(setCookies: string[]): string {
  return setCookies
    .map((cookie) => cookie.split(";")[0] ?? "")
    .filter(Boolean)
    .join("; ");
}

describe("Owner Authentication & Access Control", () => {
  const runId = randomUUID().slice(0, 8);
  const createdUserIds: string[] = [];
  // Simulates 1 trusted edge reverse proxy for multi-IP tests; dedicated tests below verify trustProxyHops = 0 too.
  const app = createApp({ trustProxyHops: 1 });

  async function seedTestUser(opts: {
    prefix: string;
    role: "OWNER" | "STAFF" | "MEMBER";
    isActive?: boolean;
    twoFactorEnabled?: boolean;
  }) {
    const email = `${opts.prefix}-${runId}@la-esperanza.test`;
    const passwordHash = await hashPassword(TEST_PASSWORD);

    const user = await prisma.user.create({
      data: {
        email,
        emailVerified: true,
        name: `Test ${opts.prefix}`,
        role: opts.role,
        isActive: opts.isActive ?? true,
        twoFactorEnabled: opts.twoFactorEnabled ?? false,
      },
    });

    await prisma.account.create({
      data: {
        userId: user.id,
        accountId: user.id,
        providerId: "credential",
        password: passwordHash,
      },
    });

    createdUserIds.push(user.id);
    return user;
  }

  beforeAll(async () => {
    await prisma.$connect();
  });

  afterAll(async () => {
    if (createdUserIds.length > 0) {
      await prisma.auditLog.deleteMany({
        where: { entityId: { in: createdUserIds } },
      });
      await prisma.user.deleteMany({
        where: { id: { in: createdUserIds } },
      });
    }
    await disconnectPrisma();
  });

  it("refuses guests on /api/admin/me with 401", async () => {
    const res = await request(app).get("/api/admin/me");
    expect(res.status).toBe(401);
  });

  it("blocks public sign-up and role injection", async () => {
    const email = `public-signup-${runId}@la-esperanza.test`;
    const res = await request(app)
      .post("/api/auth/sign-up/email")
      .set("Origin", TEST_ORIGIN)
      .send({
        name: "Attacker",
        email,
        password: TEST_PASSWORD,
        role: "OWNER",
      });

    expect(res.status).toBe(403);

    const exists = await prisma.user.findUnique({ where: { email } });
    expect(exists).toBeNull();
  });

  it("refuses MEMBER and STAFF users on /api/admin/me with 403", async () => {
    for (const role of ["MEMBER", "STAFF"] as const) {
      const user = await seedTestUser({ prefix: role.toLowerCase(), role });

      const loginRes = await request(app)
        .post("/api/auth/sign-in/email")
        .set("Origin", TEST_ORIGIN)
        .set("X-Forwarded-For", `203.0.113.${role === "MEMBER" ? 10 : 11}`)
        .send({ email: user.email, password: TEST_PASSWORD });

      expect(loginRes.status).toBe(200);
      const cookieHeader = toCookieHeader(extractSetCookies(loginRes));

      const adminRes = await request(app)
        .get("/api/admin/me")
        .set("Cookie", cookieHeader);

      expect(adminRes.status).toBe(403);
      expect(adminRes.body.code).toBe("FORBIDDEN");
    }
  });

  it("refuses inactive Owner at login", async () => {
    const inactiveOwner = await seedTestUser({
      prefix: "inactive-owner",
      role: "OWNER",
      isActive: false,
    });

    const loginRes = await request(app)
      .post("/api/auth/sign-in/email")
      .set("Origin", TEST_ORIGIN)
      .set("X-Forwarded-For", "203.0.113.12")
      .send({ email: inactiveOwner.email, password: TEST_PASSWORD });

    expect(loginRes.status).toBe(403);
  });

  it("enforces mandatory 2FA for Owners, blocks trusted devices & 2FA disable, and revokes inactive Owners immediately", async () => {
    const owner = await seedTestUser({
      prefix: "owner-2fa",
      role: "OWNER",
      isActive: true,
      twoFactorEnabled: false,
    });

    // 1. Initial login before 2FA is set up
    const loginRes = await request(app)
      .post("/api/auth/sign-in/email")
      .set("Origin", TEST_ORIGIN)
      .set("X-Forwarded-For", "203.0.113.20")
      .send({ email: owner.email, password: TEST_PASSWORD });

    expect(loginRes.status).toBe(200);
    const setCookies = extractSetCookies(loginRes);
    expect(setCookies.some((c) => /HttpOnly/i.test(c))).toBe(true);
    expect(setCookies.some((c) => /SameSite=Lax/i.test(c))).toBe(true);
    let cookieHeader = toCookieHeader(setCookies);

    // 2. Owner without 2FA is refused admin access
    const blockedBefore2fa = await request(app)
      .get("/api/admin/me")
      .set("Cookie", cookieHeader);
    expect(blockedBefore2fa.status).toBe(403);
    expect(blockedBefore2fa.body.code).toBe("TWO_FACTOR_SETUP_REQUIRED");

    // 3. Enabling 2FA with OTP method is rejected
    const otpReject = await request(app)
      .post("/api/auth/two-factor/enable")
      .set("Origin", TEST_ORIGIN)
      .set("Cookie", cookieHeader)
      .send({ password: TEST_PASSWORD, method: "otp" });
    expect(otpReject.status).toBe(400);

    // 4. Enable TOTP 2FA -> returns totpURI + backupCodes, still not active until verified
    const enableRes = await request(app)
      .post("/api/auth/two-factor/enable")
      .set("Origin", TEST_ORIGIN)
      .set("Cookie", cookieHeader)
      .send({ password: TEST_PASSWORD });

    expect(enableRes.status).toBe(200);
    const { totpURI, backupCodes } = enableRes.body as {
      totpURI: string;
      backupCodes: string[];
    };
    expect(totpURI).toContain("otpauth://totp/");
    expect(Array.isArray(backupCodes)).toBe(true);
    expect(backupCodes.length).toBeGreaterThan(0);

    // Still refused admin access before TOTP verification
    const blockedMidSetup = await request(app)
      .get("/api/admin/me")
      .set("Cookie", cookieHeader);
    expect(blockedMidSetup.status).toBe(403);

    // 5. trustDevice: true is rejected
    const totpCode = generateTotpCode(totpURI);
    const trustDeviceRes = await request(app)
      .post("/api/auth/two-factor/verify-totp")
      .set("Origin", TEST_ORIGIN)
      .set("Cookie", cookieHeader)
      .set("X-Forwarded-For", "203.0.113.21")
      .send({ code: totpCode, trustDevice: true });
    expect(trustDeviceRes.status).toBe(400);

    // 6. Verify TOTP without trustDevice -> enables 2FA
    const verifyRes = await request(app)
      .post("/api/auth/two-factor/verify-totp")
      .set("Origin", TEST_ORIGIN)
      .set("Cookie", cookieHeader)
      .set("X-Forwarded-For", "203.0.113.22")
      .send({ code: totpCode });
    expect(verifyRes.status).toBe(200);
    const refreshedCookies = extractSetCookies(verifyRes);
    if (refreshedCookies.length > 0) {
      cookieHeader = toCookieHeader(refreshedCookies);
    }

    // 7. Admin access now succeeds
    const adminOk = await request(app)
      .get("/api/admin/me")
      .set("Cookie", cookieHeader);
    expect(adminOk.status).toBe(200);
    expect(adminOk.body.user.email).toBe(owner.email);
    expect(adminOk.body.user.twoFactorEnabled).toBe(true);

    // 8. Disabling 2FA as an Owner is refused
    const disableRes = await request(app)
      .post("/api/auth/two-factor/disable")
      .set("Origin", TEST_ORIGIN)
      .set("Cookie", cookieHeader)
      .send({ password: TEST_PASSWORD });
    expect(disableRes.status).toBe(403);

    // 9. Subsequent login requires 2FA challenge (no admin access until verified with backup code)
    const secondLogin = await request(app)
      .post("/api/auth/sign-in/email")
      .set("Origin", TEST_ORIGIN)
      .set("X-Forwarded-For", "203.0.113.23")
      .send({ email: owner.email, password: TEST_PASSWORD });
    expect(secondLogin.status).toBe(200);
    expect(secondLogin.body.twoFactorRedirect).toBe(true);

    const challengeCookies = toCookieHeader(extractSetCookies(secondLogin));
    const blockedOnChallenge = await request(app)
      .get("/api/admin/me")
      .set("Cookie", challengeCookies);
    expect(blockedOnChallenge.status).toBe(401);

    // Verify using a backup code
    const firstBackupCode = backupCodes[0];
    expect(firstBackupCode).toBeDefined();
    const backupVerify = await request(app)
      .post("/api/auth/two-factor/verify-backup-code")
      .set("Origin", TEST_ORIGIN)
      .set("Cookie", challengeCookies)
      .set("X-Forwarded-For", "203.0.113.24")
      .send({ code: firstBackupCode });
    expect(backupVerify.status).toBe(200);

    const postBackupSessionCookie = toCookieHeader(
      extractSetCookies(backupVerify),
    );
    const adminAfterBackup = await request(app)
      .get("/api/admin/me")
      .set("Cookie", postBackupSessionCookie);
    expect(adminAfterBackup.status).toBe(200);

    // 10. Deactivating the Owner immediately revokes access on existing session
    await prisma.user.update({
      where: { id: owner.id },
      data: { isActive: false },
    });

    const revokedRes = await request(app)
      .get("/api/admin/me")
      .set("Cookie", postBackupSessionCookie);
    expect(revokedRes.status).toBe(403);
    expect(revokedRes.body.code).toBe("ACCOUNT_INACTIVE");
  });

  it("rejects untrusted Origin on state-changing auth & admin requests (CSRF)", async () => {
    const authCsrf = await request(app)
      .post("/api/auth/sign-in/email")
      .set("Origin", "https://evil.example")
      .set("X-Forwarded-For", "203.0.113.30")
      .send({ email: "nobody@la-esperanza.test", password: TEST_PASSWORD });
    expect(authCsrf.status).toBe(403);

    const adminCsrf = await request(app)
      .post("/api/admin/me")
      .set("Origin", "https://evil.example");
    expect(adminCsrf.status).toBe(403);
    expect(adminCsrf.body.code).toBe("CSRF_ORIGIN_MISMATCH");
  });

  it("rate limits after 5 failed login attempts per IP without blocking another IP", async () => {
    const freshApp = createApp({ trustProxyHops: 1 });
    const owner = await seedTestUser({
      prefix: "ratelimit-login",
      role: "OWNER",
    });

    for (let i = 0; i < 5; i++) {
      const failRes = await request(freshApp)
        .post("/api/auth/sign-in/email")
        .set("Origin", TEST_ORIGIN)
        .set("X-Forwarded-For", "198.51.100.50")
        .send({ email: owner.email, password: "Wrong-Password-Attempt-123!" });
      expect(failRes.status).toBe(401);
    }

    const blockedRes = await request(freshApp)
      .post("/api/auth/sign-in/email")
      .set("Origin", TEST_ORIGIN)
      .set("X-Forwarded-For", "198.51.100.50")
      .send({ email: owner.email, password: TEST_PASSWORD });
    expect(blockedRes.status).toBe(429);

    // Different client IP is unaffected
    const otherIpRes = await request(freshApp)
      .post("/api/auth/sign-in/email")
      .set("Origin", TEST_ORIGIN)
      .set("X-Forwarded-For", "198.51.100.51")
      .send({ email: owner.email, password: TEST_PASSWORD });
    expect(otherIpRes.status).toBe(200);
  });

  it("rate limits after 5 failed 2FA verification attempts per IP", async () => {
    const freshApp = createApp({ trustProxyHops: 1 });
    const owner = await seedTestUser({
      prefix: "ratelimit-2fa",
      role: "OWNER",
    });

    const loginRes = await request(freshApp)
      .post("/api/auth/sign-in/email")
      .set("Origin", TEST_ORIGIN)
      .set("X-Forwarded-For", "198.51.100.60")
      .send({ email: owner.email, password: TEST_PASSWORD });
    expect(loginRes.status).toBe(200);

    const cookieHeader = toCookieHeader(extractSetCookies(loginRes));

    const enableRes = await request(freshApp)
      .post("/api/auth/two-factor/enable")
      .set("Origin", TEST_ORIGIN)
      .set("Cookie", cookieHeader)
      .send({ password: TEST_PASSWORD });
    expect(enableRes.status).toBe(200);

    for (let i = 0; i < 5; i++) {
      const badCodeRes = await request(freshApp)
        .post("/api/auth/two-factor/verify-totp")
        .set("Origin", TEST_ORIGIN)
        .set("Cookie", cookieHeader)
        .set("X-Forwarded-For", "198.51.100.61")
        .send({ code: "000000" });
      expect(badCodeRes.status).toBeGreaterThanOrEqual(400);
      expect(badCodeRes.status).toBeLessThan(500);
    }

    const limitedRes = await request(freshApp)
      .post("/api/auth/two-factor/verify-totp")
      .set("Origin", TEST_ORIGIN)
      .set("Cookie", cookieHeader)
      .set("X-Forwarded-For", "198.51.100.61")
      .send({ code: "000000" });
    expect(limitedRes.status).toBe(429);
  });

  it("reset-owner revokes old sessions, updates password/2FA, and writes an audit log without secrets", async () => {
    const freshApp = createApp({ trustProxyHops: 1 });
    const owner = await seedTestUser({
      prefix: "reset-owner",
      role: "OWNER",
      isActive: true,
      twoFactorEnabled: false,
    });

    // Log in and complete 2FA setup so the Owner has a valid active admin session
    const loginRes = await request(freshApp)
      .post("/api/auth/sign-in/email")
      .set("Origin", TEST_ORIGIN)
      .set("X-Forwarded-For", "198.51.100.70")
      .send({ email: owner.email, password: TEST_PASSWORD });
    expect(loginRes.status).toBe(200);
    let sessionCookie = toCookieHeader(extractSetCookies(loginRes));

    const enableRes = await request(freshApp)
      .post("/api/auth/two-factor/enable")
      .set("Origin", TEST_ORIGIN)
      .set("Cookie", sessionCookie)
      .send({ password: TEST_PASSWORD });
    expect(enableRes.status).toBe(200);
    const { totpURI } = enableRes.body as { totpURI: string };

    const verifyRes = await request(freshApp)
      .post("/api/auth/two-factor/verify-totp")
      .set("Origin", TEST_ORIGIN)
      .set("Cookie", sessionCookie)
      .set("X-Forwarded-For", "198.51.100.71")
      .send({ code: generateTotpCode(totpURI) });
    expect(verifyRes.status).toBe(200);
    const postVerifyCookies = extractSetCookies(verifyRes);
    if (postVerifyCookies.length > 0) {
      sessionCookie = toCookieHeader(postVerifyCookies);
    }

    const beforeResetAdmin = await request(freshApp)
      .get("/api/admin/me")
      .set("Cookie", sessionCookie);
    expect(beforeResetAdmin.status).toBe(200);

    // Run reset-owner (password + 2FA)
    const newPassword = "Brand-New-Owner-Passphrase-2026!";
    const resetResult = await resetOwnerAccount({
      email: owner.email,
      mode: "both",
      newPassword,
      reason: "Partner lost authenticator device",
    });

    expect(resetResult.action).toBe("OWNER_PASSWORD_AND_2FA_RESET");
    expect(resetResult.sessionsRevoked).toBeGreaterThanOrEqual(1);

    // Old session immediately stops working
    const afterResetOldSession = await request(freshApp)
      .get("/api/admin/me")
      .set("Cookie", sessionCookie);
    expect(afterResetOldSession.status).toBe(401);

    // Old password is rejected
    const oldPwdLogin = await request(freshApp)
      .post("/api/auth/sign-in/email")
      .set("Origin", TEST_ORIGIN)
      .set("X-Forwarded-For", "198.51.100.72")
      .send({ email: owner.email, password: TEST_PASSWORD });
    expect(oldPwdLogin.status).toBe(401);

    // New password works, and 2FA setup is mandatory again before admin access
    const newPwdLogin = await request(freshApp)
      .post("/api/auth/sign-in/email")
      .set("Origin", TEST_ORIGIN)
      .set("X-Forwarded-For", "198.51.100.73")
      .send({ email: owner.email, password: newPassword });
    expect(newPwdLogin.status).toBe(200);

    const newSessionCookie = toCookieHeader(extractSetCookies(newPwdLogin));
    const blockedUntilNew2fa = await request(freshApp)
      .get("/api/admin/me")
      .set("Cookie", newSessionCookie);
    expect(blockedUntilNew2fa.status).toBe(403);
    expect(blockedUntilNew2fa.body.code).toBe("TWO_FACTOR_SETUP_REQUIRED");

    // Confirm AuditLog was written and contains no secrets
    const auditLog = await prisma.auditLog.findUnique({
      where: { id: resetResult.auditLogId },
    });
    expect(auditLog).not.toBeNull();
    expect(auditLog?.entityType).toBe("USER");
    expect(auditLog?.entityId).toBe(owner.id);
    expect(auditLog?.action).toBe("OWNER_PASSWORD_AND_2FA_RESET");
    expect(auditLog?.reason).toBe("Partner lost authenticator device");
    const serializedAudit = JSON.stringify(auditLog);
    expect(serializedAudit).not.toContain(newPassword);
    expect(serializedAudit).not.toContain(TEST_PASSWORD);
  });

  it("ignores spoofed X-Forwarded-For and X-Internal-Client-Ip for both rate limits and Session.ipAddress when trustProxyHops is 0", async () => {
    const directApp = createApp({ trustProxyHops: 0 });
    const owner = await seedTestUser({
      prefix: "spoof-check",
      role: "OWNER",
    });

    const loginRes = await request(directApp)
      .post("/api/auth/sign-in/email")
      .set("Origin", TEST_ORIGIN)
      .set("X-Forwarded-For", "198.51.100.250")
      .set("X-Internal-Client-Ip", "198.51.100.250")
      .send({ email: owner.email, password: TEST_PASSWORD });

    expect(loginRes.status).toBe(200);

    const sessions = await prisma.session.findMany({
      where: { userId: owner.id },
      select: { ipAddress: true },
    });
    expect(sessions.length).toBeGreaterThanOrEqual(1);
    for (const s of sessions) {
      expect(s.ipAddress).not.toBe("198.51.100.250");
      expect(s.ipAddress).toBe("127.0.0.1");
    }

    // Spoofing a different X-Forwarded-For on every failed attempt still triggers 429 on the 6th attempt
    for (let i = 1; i <= 5; i++) {
      const failRes = await request(directApp)
        .post("/api/auth/sign-in/email")
        .set("Origin", TEST_ORIGIN)
        .set("X-Forwarded-For", `198.51.100.${i}`)
        .set("X-Internal-Client-Ip", `198.51.100.${i}`)
        .send({ email: owner.email, password: "Wrong-Password-Spoof-123!" });
      expect(failRes.status).toBe(401);
    }

    const blockedRes = await request(directApp)
      .post("/api/auth/sign-in/email")
      .set("Origin", TEST_ORIGIN)
      .set("X-Forwarded-For", "198.51.100.99")
      .set("X-Internal-Client-Ip", "198.51.100.99")
      .send({ email: owner.email, password: TEST_PASSWORD });
    expect(blockedRes.status).toBe(429);
  });

  it("enforces per-email login limit of 10 failures per 15 min across rotating IPs with identical error for unknown emails", async () => {
    const proxyApp = createApp({ trustProxyHops: 1 });
    const owner = await seedTestUser({
      prefix: "email-limit",
      role: "OWNER",
    });

    // Known email with varying case and spaces across 10 different IPs
    for (let i = 1; i <= 10; i++) {
      const variedEmail =
        i % 2 === 0 ? `  ${owner.email.toUpperCase()}  ` : owner.email;
      const failRes = await request(proxyApp)
        .post("/api/auth/sign-in/email")
        .set("Origin", TEST_ORIGIN)
        .set("X-Forwarded-For", `203.0.113.${100 + i}`)
        .send({ email: variedEmail, password: "Wrong-Password-Email-Limit!" });
      expect(failRes.status).toBe(401);
    }

    const knownBlocked = await request(proxyApp)
      .post("/api/auth/sign-in/email")
      .set("Origin", TEST_ORIGIN)
      .set("X-Forwarded-For", "203.0.113.150")
      .send({ email: owner.email, password: TEST_PASSWORD });
    expect(knownBlocked.status).toBe(429);

    // Unknown email across 10 different IPs gets the exact same 429 error on the 11th attempt
    const unknownEmail = `unknown-${runId}@la-esperanza.test`;
    for (let i = 1; i <= 10; i++) {
      const failRes = await request(proxyApp)
        .post("/api/auth/sign-in/email")
        .set("Origin", TEST_ORIGIN)
        .set("X-Forwarded-For", `203.0.113.${160 + i}`)
        .send({
          email: i % 2 === 0 ? unknownEmail.toUpperCase() : unknownEmail,
          password: "Wrong-Password-Email-Limit!",
        });
      expect(failRes.status).toBe(401);
    }

    const unknownBlocked = await request(proxyApp)
      .post("/api/auth/sign-in/email")
      .set("Origin", TEST_ORIGIN)
      .set("X-Forwarded-For", "203.0.113.199")
      .send({ email: unknownEmail, password: TEST_PASSWORD });
    expect(unknownBlocked.status).toBe(429);
    expect(unknownBlocked.body).toEqual(knownBlocked.body);
  });
});
