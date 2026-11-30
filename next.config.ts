import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  experimental: {
    // Scanner + analysis fan out to many upstream requests; keep the
    // route handler alive long enough on Vercel Hobby/Pro.
    proxyTimeout: 60_000,
  },
};

export default nextConfig;
