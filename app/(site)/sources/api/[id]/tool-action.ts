"use server";

import { cookies, headers } from "next/headers";
import { z } from "zod";
import { runAction } from "@/lib/action-result";
import { callOwnTool } from "@/lib/agent/mcp-apps";
import { apiRequestToolEntries, apiToolEntries, entryHasApp, serviceToolEntries, type ToolEntry } from "@/lib/api-tool-apps";
import { findApi } from "@/lib/apis";
import { getCurrentUser } from "@/lib/auth";
import { clientAddress, consumeFreeMessage, freeChatConfig, GUEST_COOKIE, subjectsFor } from "@/lib/free-chat";
import { getT } from "@/lib/i18n/server";
import { exposedServices, getExposure } from "@/lib/mcp/exposure";
import { meterToolCall, type McpToolResponse } from "@/lib/mcp/meter";
import { executeTool } from "@/lib/mcp/runtime";
import type { CallerContext, ToolInput } from "@/lib/mcp/types";

export type ToolRunData = { input: ToolInput; output: McpToolResponse };
export type ToolRunScope = { kind: "api"; id: string } | { kind: "service"; id: string; apiId?: string };
export type ToolRunResult = ({ ok: true; data: ToolRunData }
  | { ok: false; error: string; signIn?: boolean }) & { remaining?: number };

const toolArguments = z.record(z.string(), z.unknown());

export async function runApiTool(apiId: string, operationId: string, args: unknown): Promise<ToolRunResult> {
  const api = typeof apiId === "string" ? findApi(apiId) : null;
  const entry = api ? apiToolEntries(api).find(({ operation }) => operation.name === operationId) : undefined;
  return runTool(entry, args);
}

export async function runServiceTool(serviceId: string, operationId: string, args: unknown, apiId?: string): Promise<ToolRunResult> {
  if (typeof serviceId !== "string") return runTool(undefined, args);
  const api = typeof apiId === "string" ? findApi(apiId) : null;
  const entries = apiId === undefined ? serviceToolEntries(serviceId) : api ? apiRequestToolEntries(api, serviceId) : [];
  return runTool(entries.find(({ operation }) => operation.name === operationId), args);
}

async function runTool(entry: ToolEntry | undefined, args: unknown): Promise<ToolRunResult> {
  const result = await runAction<ToolRunResult>(async () => {
    if (!entry) throw new Error("NOT_FOUND");

    const { service, tool, operation, fixed } = entry;
    const input = operation.inputSchema.parse({ ...toolArguments.parse(args), ...fixed }) as ToolInput;
    if (tool.operations) input.action = operation.name;

    const user = await getCurrentUser();
    const scope = { apiKeyId: null, scopes: [service.id] };
    let caller: CallerContext;
    let remaining: number | undefined;
    if (user) {
      const [exposed] = exposedServices([service], await getExposure(user.id));
      const visible = exposed?.tools.find(({ name }) => name === tool.name);
      if (!visible || (visible.operations && !visible.operations.some(({ name }) => name === operation.name))) {
        const t = await getT();
        return { ok: false, error: t("Enable this tool in your MCP settings to run this request.") };
      }
      caller = { ...scope, userId: user.id, channel: "web" };
    } else {
      const config = freeChatConfig();
      const t = await getT();
      if (!config.enabled) return { ok: false, error: t("Sign in to run this tool."), signIn: true };

      const [jar, requestHeaders] = await Promise.all([cookies(), headers()]);
      const existing = jar.get(GUEST_COOKIE)?.value;
      const guestId = existing || crypto.randomUUID();
      const subjects = subjectsFor(guestId, clientAddress(requestHeaders));
      if (!existing) jar.set(GUEST_COOKIE, guestId, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: 60 * 60 * 24 * 365, path: "/" });
      const { allowed, quota } = await consumeFreeMessage({ guest: subjects.guest!, ip: subjects.ip }, config);
      remaining = quota.remaining;
      if (!allowed) return { ok: false, error: t("You've used today's free requests. Sign in to continue."), signIn: true, remaining };
      caller = { ...scope, userId: subjects.guest!, guest: true, channel: "free" };
    }

    const output = entryHasApp(entry)
      ? await callOwnTool(caller, tool.name, tool.name, input)
      : await meterToolCall(caller, { service: service.id, tool: tool.name }, () => executeTool(service, tool, input));
    if (output.isError) return { ok: false, error: output.content[0]?.text ?? (await getT())("Something went wrong. Please try again."), remaining };
    return { ok: true, data: { input, output }, remaining };
  });
  return result.ok ? result.data : result;
}
