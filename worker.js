import layout from "satori/layout.wasm";
import resvg from "@resvg/resvg-wasm/index_bg.wasm";

// Defer OpenNext (including the Node proxy) until the first event. Loading it
// at module scope exceeds Workers' startup CPU budget on this catalogue.
async function handle(request, env, ctx) {
  const { default: app } = await import("./.open-next/worker.js");
  const APP_URL = env.APP_URL || env.NEXT_PUBLIC_SITE_URL;
  return app.fetch(request, { ...env, APP_URL, layout, resvg }, ctx);
}

const worker = {
  fetch: handle,
  async scheduled(controller, env, ctx) {
    const origin = env.APP_URL || env.NEXT_PUBLIC_SITE_URL;
    if (!origin || !env.CRON_SECRET) throw new Error("Missing cron origin or secret");
    // Call the same authenticated route in-process. Never forward the secret over the network.
    const request = new Request(new URL("/api/cron/tasks", origin), {
      headers: { authorization: `Bearer ${env.CRON_SECRET}` },
    });
    const response = await handle(request, env, ctx);
    await response.body?.cancel();
    if (!response.ok) throw new Error(`Task scheduler failed (HTTP ${response.status})`);
  },
};

export default worker;
