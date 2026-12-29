import { createHash, timingSafeEqual } from "node:crypto";
import { revalidatePath, revalidateTag } from "next/cache";
import { NextResponse, type NextRequest } from "next/server";

const API_SERVER_URL = (
  process.env.API_SERVER_URL ?? "http://localhost:4000"
).replace(/\/$/, "");

function sha256Buffer(value: string): Buffer {
  return createHash("sha256").update(value, "utf8").digest();
}

function hasValidInternalRevalidateSecret(request: NextRequest): {
  headerPresent: boolean;
  valid: boolean;
} {
  const provided = request.headers.get("x-revalidate-secret")?.trim() ?? "";
  if (!provided) {
    return { headerPresent: false, valid: false };
  }

  const configured = process.env.INTERNAL_REVALIDATE_SECRET?.trim() ?? "";
  if (!configured) {
    return { headerPresent: true, valid: false };
  }

  const valid = timingSafeEqual(sha256Buffer(provided), sha256Buffer(configured));
  return { headerPresent: true, valid };
}

function resolveExpectedOrigin(request: NextRequest): string | null {
  const host = request.headers.get("host")?.trim();
  if (!host) {
    return request.nextUrl.origin;
  }
  const forwardedProto = request.headers
    .get("x-forwarded-proto")
    ?.split(",")[0]
    ?.trim();
  const protocol =
    forwardedProto === "https" || forwardedProto === "http"
      ? `${forwardedProto}:`
      : request.nextUrl.protocol;
  try {
    return new URL(`${protocol}//${host}`).origin;
  } catch {
    return null;
  }
}

function isTrustedSameOrigin(request: NextRequest): string | null {
  const secFetchSite = request.headers.get("sec-fetch-site");
  if (
    secFetchSite &&
    secFetchSite !== "same-origin" &&
    secFetchSite !== "none"
  ) {
    return null;
  }

  const rawOrigin = request.headers.get("origin")?.trim();
  if (!rawOrigin) {
    return null;
  }

  let parsedOrigin: string;
  try {
    parsedOrigin = new URL(rawOrigin).origin;
  } catch {
    return null;
  }

  const expectedOrigin = resolveExpectedOrigin(request);
  if (!expectedOrigin || parsedOrigin !== expectedOrigin) {
    return null;
  }

  return parsedOrigin;
}

export async function POST(request: NextRequest) {
  const internalAuth = hasValidInternalRevalidateSecret(request);
  if (internalAuth.headerPresent) {
    if (!internalAuth.valid) {
      return NextResponse.json(
        { error: "Forbidden" },
        { status: 403, headers: { "Cache-Control": "no-store" } },
      );
    }

    revalidateTag("public-products", { expire: 0 });
    revalidateTag("public-reviews", { expire: 0 });
    revalidateTag("public-delivery-settings", { expire: 0 });
    revalidatePath("/");

    return NextResponse.json(
      { revalidated: true },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
  }

  const verifiedOrigin = isTrustedSameOrigin(request);
  if (!verifiedOrigin) {
    return NextResponse.json(
      { error: "Forbidden origin" },
      { status: 403, headers: { "Cache-Control": "no-store" } },
    );
  }

  const cookieHeader = request.headers.get("cookie") ?? "";
  if (!cookieHeader) {
    return NextResponse.json(
      { error: "Unauthorized" },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  }

  let meStatus = 0;
  try {
    const meRes = await fetch(`${API_SERVER_URL}/api/admin/me`, {
      method: "GET",
      headers: {
        cookie: cookieHeader,
        origin: verifiedOrigin,
      },
      cache: "no-store",
    });
    meStatus = meRes.status;
  } catch {
    return NextResponse.json(
      { error: "Could not verify session" },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }

  if (meStatus !== 200) {
    return NextResponse.json(
      { error: meStatus === 401 ? "Unauthorized" : "Forbidden" },
      {
        status: meStatus === 401 ? 401 : 403,
        headers: { "Cache-Control": "no-store" },
      },
    );
  }

  revalidateTag("public-products", { expire: 0 });
  revalidateTag("public-reviews", { expire: 0 });
  revalidateTag("public-delivery-settings", { expire: 0 });
  revalidatePath("/");

  return NextResponse.json(
    { revalidated: true },
    { status: 200, headers: { "Cache-Control": "no-store" } },
  );
}
