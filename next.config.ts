import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Cache Components / partial prerendering are off: every CRM page is per-person and
  // rendered on request, and the Cloudflare adapter does not fully support them yet.
  async redirects() {
    return [{ source: "/renewals", destination: "/contracts", permanent: true }];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
