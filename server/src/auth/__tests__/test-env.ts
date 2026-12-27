import { existsSync } from "node:fs";
import { resolve } from "node:path";

function parseDbIdentity(urlStr: string): { host: string; dbName: string } {
  const parsed = new URL(urlStr);
  // Strip Neon's "-pooler" host suffix when comparing pooled vs direct endpoints
  const normalizedHost = parsed.hostname.toLowerCase().replace("-pooler.", ".");
  const dbName = parsed.pathname.replace(/^\//, "").toLowerCase();
  return { host: normalizedHost, dbName };
}

/**
 * Ensures tests run strictly against TEST_DATABASE_URL and refuses to run if
 * TEST_DATABASE_URL is missing or points to the main DATABASE_URL / DIRECT_URL.
 */
export function configureTestDatabaseEnv(): string {
  const envPath = resolve(import.meta.dirname, "../../../.env");
  if (existsSync(envPath)) {
    process.loadEnvFile(envPath);
  }

  const testDbUrl = process.env.TEST_DATABASE_URL?.trim();
  if (!testDbUrl) {
    throw new Error(
      "Refusing to run tests: TEST_DATABASE_URL is missing. Configure a dedicated Neon test branch.",
    );
  }

  const testIdentity = parseDbIdentity(testDbUrl);

  for (const mainVarName of ["DATABASE_URL", "DIRECT_URL"] as const) {
    const mainUrl = process.env[mainVarName]?.trim();
    if (!mainUrl) continue;

    if (mainUrl === testDbUrl) {
      throw new Error(
        `Refusing to run tests: TEST_DATABASE_URL matches ${mainVarName}`,
      );
    }

    const mainIdentity = parseDbIdentity(mainUrl);
    if (
      mainIdentity.host === testIdentity.host &&
      mainIdentity.dbName === testIdentity.dbName
    ) {
      throw new Error(
        `Refusing to run tests: TEST_DATABASE_URL points to the same database as ${mainVarName}`,
      );
    }
  }

  process.env.NODE_ENV = "test";
  process.env.DATABASE_URL = testDbUrl;
  process.env.DIRECT_URL = testDbUrl;
  process.env.BETTER_AUTH_URL =
    process.env.BETTER_AUTH_URL ?? "http://localhost:3000";
  process.env.CLIENT_ORIGIN =
    process.env.CLIENT_ORIGIN ?? "http://localhost:3000";
  process.env.TRUST_PROXY_HOPS = "0";
  process.env.BETTER_AUTH_SECRET =
    process.env.BETTER_AUTH_SECRET ??
    "test-only-secret-at-least-32-characters-long";

  return testDbUrl;
}
