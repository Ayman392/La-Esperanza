import type { NextConfig } from "next";

const apiServerUrl = (
  process.env.API_SERVER_URL ?? "http://localhost:4000"
).replace(/\/$/, "");

const rawCloudName = process.env.CLOUDINARY_CLOUD_NAME?.trim() ?? "";
const cloudinaryCloudName = /^[a-zA-Z0-9_-]+$/.test(rawCloudName)
  ? rawCloudName
  : "";

const cloudinaryImgSrc = cloudinaryCloudName
  ? `https://res.cloudinary.com/${cloudinaryCloudName}/`
  : "https://res.cloudinary.com";

const cloudinaryPathname = cloudinaryCloudName
  ? `/${cloudinaryCloudName}/**`
  : "/**";

const isProduction = process.env.NODE_ENV === "production";

const contentSecurityPolicy = [
  "default-src 'self'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  "object-src 'none'",
  `img-src 'self' ${cloudinaryImgSrc}`,
  "font-src 'self' data:",
  "style-src 'self' 'unsafe-inline'",
  isProduction
    ? "script-src 'self' 'unsafe-inline'"
    : "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
  isProduction ? "connect-src 'self'" : "connect-src 'self' ws: wss:",
  ...(isProduction ? ["upgrade-insecure-requests"] : []),
].join("; ");

const securityHeaders = [
  {
    key: "Content-Security-Policy",
    value: contentSecurityPolicy,
  },
  {
    key: "X-Content-Type-Options",
    value: "nosniff",
  },
  {
    key: "X-Frame-Options",
    value: "DENY",
  },
  {
    key: "Referrer-Policy",
    value: "strict-origin-when-cross-origin",
  },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=()",
  },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "res.cloudinary.com",
        pathname: cloudinaryPathname,
      },
    ],
  },
  async rewrites() {
    return [
      {
        source: "/api/:path*",
        destination: `${apiServerUrl}/api/:path*`,
      },
    ];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: securityHeaders,
      },
    ];
  },
};

export default nextConfig;
