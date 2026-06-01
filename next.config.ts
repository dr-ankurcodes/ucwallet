import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: 'export',
  trailingSlash: true,
  images: {
    unoptimized: true,
  },
  // Allow the dev server to accept requests from specific LAN origins so that
  // physical mobile devices on the same network can access `next dev`.
  // Next.js 15+ blocks non-localhost origins by default (DNS rebinding protection).
  // Wildcard IP patterns are NOT supported — exact hostnames/IPs must be used.
  // Set DEV_ALLOWED_ORIGINS in .env.local (gitignored) with your machine's LAN IP.
  // Multiple IPs can be comma-separated: DEV_ALLOWED_ORIGINS=192.168.1.10,10.0.0.5
  // This only applies to `next dev` — production builds are unaffected.
  allowedDevOrigins: process.env.DEV_ALLOWED_ORIGINS
    ? process.env.DEV_ALLOWED_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean)
    : [],
};

export default nextConfig;
