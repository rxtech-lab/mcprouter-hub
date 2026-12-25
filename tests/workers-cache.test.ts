import { afterEach, expect, it, vi } from "vitest";
import { cached, setCacheForTesting } from "@/lib/mcp/cache";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  setCacheForTesting(null);
});

it("uses the Workers cache with opaque keys and per-tool expiration", async () => {
  const entries = new Map<string, Response>();
  const open = vi.fn(async () => ({
    match: async (url: string) => entries.get(url)?.clone(),
    put: async (url: string, response: Response) => entries.set(url, response),
  }));
  vi.stubGlobal("caches", { open });
  const load = vi.fn(async () => ({ data: [42] }));
  const key = "POST https://example.test/?token=private";
  await cached(key, 60, load);
  expect(await cached(key, 60, load)).toEqual({ data: [42] });
  expect(load).toHaveBeenCalledTimes(1);
  expect(open).toHaveBeenCalledWith("mcprouter-upstream");
  const [[url, response]] = [...entries];
  expect(url).not.toContain("private");
  expect(response.headers.get("cache-control")).toBe("public, max-age=60");
  await cached(key, 0, load);
  expect(load).toHaveBeenCalledTimes(2);
});

it("expires local entries and leaves failed requests uncached", async () => {
  vi.useFakeTimers();
  const load = vi.fn().mockRejectedValueOnce(new Error("unavailable")).mockResolvedValue("ok");
  await expect(cached("local", 3, load)).rejects.toThrow("unavailable");
  expect(await cached("local", 3, load)).toBe("ok");
  await cached("local", 3, load);
  expect(load).toHaveBeenCalledTimes(2);
  vi.advanceTimersByTime(3000);
  await cached("local", 3, load);
  expect(load).toHaveBeenCalledTimes(3);
});
