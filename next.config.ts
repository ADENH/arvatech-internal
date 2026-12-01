import type { NextConfig } from "next";
import { securityHeaders } from "./src/lib/security-headers";

const nextConfig: NextConfig = {
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  // The proxy skips these paths (no CSP needed on assets), so the static security headers are set here.
  async headers() {
    const list = Object.entries(securityHeaders(process.env.NODE_ENV === "production")).map(([key, value]) => ({ key, value }));
    return ["/_next/static/:path*", "/_next/image", "/favicon.ico"].map((source) => ({ source, headers: list }));
  },
};

export default nextConfig;
