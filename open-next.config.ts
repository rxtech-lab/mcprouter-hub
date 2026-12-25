import { defineCloudflareConfig } from "@opennextjs/cloudflare";

const config = {
  ...defineCloudflareConfig({ routePreloadingBehavior: "none" }),
  buildCommand: "bun run build:next",
};

export default config;
