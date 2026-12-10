import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { services } from "@/generated/registry";
import { setCacheForTesting } from "@/lib/mcp/cache";
import { executeTool } from "@/lib/mcp/runtime";
import { hkDate, liveCases } from "@/mcp/live-checks";

describe("live check inputs", () => {
  const tools = services.flatMap((service) => service.tools.flatMap((tool) => [tool, ...(tool.operations ?? [])]));

  it("cover every tool, so the scheduled live check calls it", () => {
    expect(tools.map((tool) => tool.name).filter((name) => !liveCases[name])).toEqual([]);
  });

  it("only name tools that exist", () => {
    const names = new Set(tools.map((tool) => tool.name));
    expect(Object.keys(liveCases).filter((name) => !names.has(name))).toEqual([]);
  });

  it("pass each tool's input schema", () => {
    for (const tool of tools) {
      const input = liveCases[tool.name]?.input;
      if (input && typeof input !== "function") expect(tool.inputSchema.safeParse(input).success, tool.name).toBe(true);
    }
  });

  it("dates days in Hong Kong time", () => {
    expect(hkDate(0, new Date("2026-10-18T16:30:00Z"))).toBe("20261019");
    expect(hkDate(-1, new Date("2026-10-18T15:30:00Z"))).toBe("20261017");
  });
});

describe("cyclone track live check", () => {
  const service = services.find((item) => item.id === "hko-cyclone")!;
  const tool = service.tools.find((item) => item.name === "hko_cyclone_track")!;
  const check = liveCases.hko_cyclone_track;

  beforeEach(() => {
    setCacheForTesting({ get: async () => null, set: async () => {}, delete: async () => {}, expireTag: async () => {} });
  });
  afterEach(() => {
    setCacheForTesting(null);
    vi.unstubAllGlobals();
  });

  it("skips a valid empty Observatory list", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<TropicalCycloneList></TropicalCycloneList>")));
    const inactive = await executeTool(service, tool, {}).catch((error: unknown) => error);
    expect(inactive).toMatchObject({ message: expect.stringMatching(/not tracking any tropical cyclone/) });
    expect(check.skipOn?.(inactive)).toBe(true);
  });

  it.each(["<html>Maintenance</html>", "<TropicalCycloneList><TropicalCyclone /></TropicalCycloneList>"])(
    "fails for a malformed Observatory list (%s)",
    async (body) => {
      vi.stubGlobal("fetch", vi.fn(async () => new Response(body)));
      const failure = await executeTool(service, tool, {}).catch((error: unknown) => error);
      expect(failure).toMatchObject({ code: "upstream_parse" });
      expect(check.skipOn?.(failure)).toBe(false);
    },
  );
});
