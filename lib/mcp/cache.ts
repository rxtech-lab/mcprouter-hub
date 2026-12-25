import { createHash } from "node:crypto";

type UpstreamCache = {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown, options: { ttl: number }): Promise<void>;
};

// Cache keys can contain query strings and POST bodies. Keep them out of URLs and logs.
function cacheUrl(key: string) {
  const digest = createHash("sha256").update(key).digest("hex");
  return new URL(`/mcprouter-upstream/v1/${digest}`, process.env.APP_URL || "https://mcprouter.app").href;
}

function workersCache(): UpstreamCache {
  const cache = caches.open("mcprouter-upstream");
  return {
    async get(key) {
      const response = await (await cache).match(cacheUrl(key));
      return response?.json();
    },
    async set(key, value, { ttl }) {
      await (await cache).put(cacheUrl(key), Response.json(value, {
        headers: { "Cache-Control": `public, max-age=${ttl}` },
      }));
    },
  };
}

// Bounded fallback for local Next.js and command-line utilities.
const local = new Map<string, { expires: number; value: unknown }>();
const localCache: UpstreamCache = {
  async get(key) {
    const hit = local.get(key);
    if (hit && hit.expires > Date.now()) return hit.value;
    local.delete(key);
  },
  async set(key, value, { ttl }) {
    if (local.size >= 100) local.delete(local.keys().next().value!);
    local.set(key, { expires: Date.now() + ttl * 1000, value });
  },
};

let override: UpstreamCache | null = null;

export async function cached<T>(key: string, ttlSeconds: number, load: () => Promise<T>): Promise<T> {
  if (ttlSeconds <= 0) return load();
  const cache = override ?? (typeof caches === "undefined" ? localCache : workersCache());
  try {
    const hit = await cache.get(key);
    if (hit !== null && hit !== undefined) return hit as T;
  } catch (error) {
    console.warn("[mcp-cache] read failed", error);
  }
  const value = await load();
  try {
    await cache.set(key, value, { ttl: ttlSeconds });
  } catch (error) {
    console.warn("[mcp-cache] write failed", error);
  }
  return value;
}

export function setCacheForTesting(value: (UpstreamCache & { delete?(key: string): Promise<void>; expireTag?(tag: string): Promise<void> }) | null) {
  override = value;
  local.clear();
}
