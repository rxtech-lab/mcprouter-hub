import { beforeEach, expect, it, vi } from "vitest";
import { apiRequestToolOptions, apiToolOptions, serviceToolOptions } from "@/lib/api-tool-apps";
import { findApi } from "@/lib/apis";
import { OPEN_EXPOSURE } from "@/lib/mcp/exposure";
import { runRequestExample, runServiceRequest } from "@/app/(site)/sources/api/[id]/request-action";
import { runApiTool } from "@/app/(site)/sources/api/[id]/tool-action";

const mocks = vi.hoisted(() => ({ call: vi.fn(), user: vi.fn(), quota: vi.fn(), exposure: vi.fn(), meter: vi.fn() }));
vi.mock("@/lib/agent/mcp-apps", () => ({ callOwnTool: mocks.call }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: mocks.user }));
vi.mock("@/lib/mcp/meter", () => ({ meterToolCall: mocks.meter }));
vi.mock("@/lib/i18n/server", () => ({ getT: async () => (message: string) => message }));
vi.mock("@/lib/mcp/exposure", async (original) => ({
  ...await original<typeof import("@/lib/mcp/exposure")>(), getExposure: mocks.exposure,
}));
vi.mock("@/lib/free-chat", async (original) => ({
  ...await original<typeof import("@/lib/free-chat")>(), consumeFreeMessage: mocks.quota,
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => ({ value: "visitor" }) }),
  headers: async () => new Headers({ "x-real-ip": "203.0.113.10" }),
}));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.user.mockResolvedValue({ id: "member" });
  mocks.exposure.mockResolvedValue(OPEN_EXPOSURE);
  mocks.quota.mockResolvedValue({ allowed: true, quota: { remaining: 14 } });
  mocks.call.mockResolvedValue({ content: [{ type: "text", text: '{"data":[],"meta":{}}' }], structuredContent: { data: [] } });
  mocks.meter.mockResolvedValue({ content: [{ type: "text", text: '{"data":[],"meta":{}}' }] });
});

it("selects the tool for this publisher API and uses the reference and locale for defaults", () => {
  const [mtr] = apiToolOptions(findApi("API-0014")!, "zh-HK");
  expect(mtr.id).toBe("mtr_next_train");
  expect(mtr.fields.map(({ name, default: value }) => [name, value])).toEqual([["line", "TML"], ["sta", "HUH"], ["lang", "tc"]]);
  expect(apiToolOptions(findApi("API-0015")!, "en").map(({ id }) => id)).toEqual(["mtr_light_rail_schedule"]);
  expect(apiToolOptions(findApi("API-0640")!, "en").map(({ id }) => id)).toEqual(["shipping_seaborne_cargo_monthly"]);
  expect(apiToolOptions(findApi("API-1541")!, "en")).toEqual([]);
});

it("rejects unavailable operations, including siblings in the same service, before checking the session or running a tool", async () => {
  for (const [api, tool] of [["API-0015", "mtr_next_train"], ["API-0003", "citybus_eta"], ["API-1541", "dpo_bus_stop_eta"], ["API-0022", "ferry_arrivals"]]) {
    expect(await runApiTool(api, tool, {})).toMatchObject({ ok: false });
  }
  expect(await runApiTool("API-0014", "mtr_next_train", { line: "TML" })).toMatchObject({ ok: false });
  expect(mocks.user).not.toHaveBeenCalled();
  expect(mocks.call).not.toHaveBeenCalled();
});

it("validates the selected bus operation and uses its public tool and the member's metering", async () => {
  const input = { stopId: "001027", route: "1", action: "citybus_eta" };
  expect(await runApiTool("API-0004", "citybus_eta", { ...input, action: "kmb_route_eta" })).toMatchObject({ ok: true, data: { input } });
  expect(mocks.call).toHaveBeenCalledWith({ userId: "member", apiKeyId: null, scopes: ["hk-bus"], channel: "web" }, "bus", "bus", expect.objectContaining(input));
  expect(mocks.quota).not.toHaveBeenCalled();
});

it("keeps shared ferry operations on the page's provider", async () => {
  await runApiTool("API-0020", "ferry_arrivals", { route: "CECC", operator: "hkkf" });
  expect(mocks.call).toHaveBeenCalledWith(expect.anything(), "ferry_arrivals", "ferry_arrivals", expect.objectContaining({ operator: "sunferry" }));
});

it("honors a member's hidden operations", async () => {
  mocks.exposure.mockResolvedValue({ ...OPEN_EXPOSURE, hiddenTools: ["citybus_eta"] });
  expect(await runApiTool("API-0004", "citybus_eta", { stopId: "001027", route: "1" })).toMatchObject({ ok: false });
  expect(mocks.call).not.toHaveBeenCalled();
});

it("uses the existing guest allowance and never executes a declined request", async () => {
  mocks.user.mockResolvedValue(null);
  const args = { line: "TML", sta: "HUH" };
  expect(await runApiTool("API-0014", "mtr_next_train", args)).toMatchObject({ ok: true });
  expect(mocks.quota).toHaveBeenCalledWith({ guest: "guest:visitor", ip: expect.stringMatching(/^ip:/) }, expect.anything());
  expect(mocks.call).toHaveBeenCalledWith(expect.objectContaining({ userId: "guest:visitor", guest: true, channel: "free" }), "mtr_next_train", "mtr_next_train", { ...args, lang: "en" });

  mocks.quota.mockResolvedValue({ allowed: false, quota: { remaining: 0 } });
  expect(await runApiTool("API-0014", "mtr_next_train", args)).toMatchObject({ ok: false, signIn: true });
  expect(mocks.call).toHaveBeenCalledTimes(1);
});

it("returns the same result and validated app input from one metered test request", async () => {
  mocks.user.mockResolvedValue(null);
  const args = { line: "TML", sta: "HUH" };
  expect(await runRequestExample("API-0014", "mcp", JSON.stringify(args))).toMatchObject({
    ok: true, remaining: 14, data: {
      body: '{"data":[],"meta":{}}', app: { toolId: "mtr_next_train", input: { ...args, lang: "en" } },
    },
  });
  expect(mocks.quota).toHaveBeenCalledTimes(1);
  expect(mocks.call).toHaveBeenCalledTimes(1);
});

it("opens the matching census tool even when the API has no curated example or app", async () => {
  const service = "censtatd-census-history";
  const api = findApi("API-0210")!;
  const tools = apiRequestToolOptions(api, service, "zh-HK");
  expect(tools.map(({ id }) => id)).toEqual(["census_2011_ssbg"]);
  expect(tools[0].app).toBeUndefined();

  expect(await runServiceRequest(service, "census_2006_ssbg", {}, api.id)).toMatchObject({ ok: false });
  expect(mocks.user).not.toHaveBeenCalled();
  expect(await runServiceRequest(service, "census_2011_ssbg", { lang: "tc", limit: 1 }, api.id)).toMatchObject({
    ok: true, data: { json: true, truncated: false },
  });
  expect(mocks.meter).toHaveBeenCalledOnce();
  expect(mocks.call).not.toHaveBeenCalled();
});

it("offers the Building Business app through its service and matching API", async () => {
  const service = "censtatd-building-business";
  const tool = "architecture_selected_statistics";
  expect(serviceToolOptions(service, "zh-HK").find(({ id }) => id === tool)?.app?.resourceUri).toBe(`ui://mcprouter/${service}`);
  expect(apiToolOptions(findApi("API-0687")!, "zh-HK").map(({ id }) => id)).toEqual([tool]);
  expect(await runServiceRequest(service, "hko_current_weather", {})).toMatchObject({ ok: false });
  expect(await runServiceRequest(service, tool, { lang: "tc", limit: 1 })).toMatchObject({ ok: true, data: { app: { toolId: tool } } });
});
