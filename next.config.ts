import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Browser tests can run alongside the developer server.
  distDir: process.env.NEXT_E2E === "true" ? ".next-e2e" : ".next",
  // Cache eligibility must see the original RSC/prefetch headers and _rsc query.
  // Next otherwise strips these before invoking proxy.ts.
  skipProxyUrlNormalize: true,
  // The account menu sits at the bottom of the navigation rail.
  devIndicators: { position: "bottom-right" },
  // Keep the optional Webpack build path styled as well. The Tailwind loader
  // implements Webpack's loader interface (also consumed by Turbopack).
  webpack(config) {
    config.module.rules.push({
      // Keep Next's CSS extraction rules; only preprocess their input.
      oneOf: [{ test: /\.css$/, enforce: "pre", use: ["@tailwindcss/turbopack"] }],
    });
    return config;
  },
  turbopack: {
    // Local development keeps file-backed SQLite and native image rendering.
    resolveAlias: process.env.CLOUDFLARE_BUILD ? {
      // Turbopack resolves the Node condition before OpenNext runs. Select
      // the MCP SDK's workerd validator here to avoid Ajv runtime codegen.
      "@modelcontextprotocol/server/_shims": "./node_modules/@modelcontextprotocol/server/dist/shimsWorkerd.mjs",
      "drizzle-orm/libsql": "drizzle-orm/libsql/web",
      "@/lib/cards/renderer": "./lib/cards/renderer-cloudflare.ts",
    } : {},
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
