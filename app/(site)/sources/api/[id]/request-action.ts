"use server";

import { cookies, headers } from "next/headers";
import { z } from "zod";
import { serviceById } from "@/generated/registry";
import { runAction } from "@/lib/action-result";
import { hongKongApiReferences, publisherExample, publisherRequestUrl } from "@/lib/api-reference";
import { MAX_RESPONSE_PREVIEW_SIZE, responsePreview, type ResponsePreview } from "@/lib/api-response-preview";
import { apiToolEntries } from "@/lib/api-tool-apps";
import { findApi } from "@/lib/apis";
import { getCurrentUser } from "@/lib/auth";
import { clientAddress, consumeFreeMessage, freeChatConfig, GUEST_COOKIE, subjectsFor } from "@/lib/free-chat";
import { getT } from "@/lib/i18n/server";
import { exposedServices, getExposure } from "@/lib/mcp/exposure";
import { UpstreamError } from "@/lib/mcp/fetcher";
import { meterToolCall } from "@/lib/mcp/meter";
import { executeTool } from "@/lib/mcp/runtime";
import type { CallerContext, ToolInput } from "@/lib/mcp/types";
import { activeDatasets } from "@/lib/sources";
import { runApiTool, runServiceTool, type ToolRunResult } from "./tool-action";

export type RequestKind = "mcp" | "publisher";

export type RequestResponse = ResponsePreview & { app?: { toolId: string; callId: string; input: ToolInput } };

export type RequestResult =
  | { ok: true; data: RequestResponse; remaining?: number }
  | { ok: false; error: string; signIn?: boolean; remaining?: number };

type PreparedRequest = { service: string; tool: string; send: () => Promise<ResponsePreview> };

const argumentsSchema = z.record(z.string(), z.unknown());
const querySchema = z.record(z.string(), z.string().max(1000));

function toolResponse(toolId: string, result: ToolRunResult): RequestResult {
  if (!result.ok) return result;
  const { input, output } = result.data;
  const body = output.content[0]?.text ?? "";
  const data: RequestResponse = output.structuredContent
    ? { body, json: true, truncated: false, app: { toolId, callId: crypto.randomUUID(), input } }
    : responsePreview(body);
  return { ok: true, data, remaining: result.remaining };
}

export async function runServiceRequest(serviceId: string, operationId: string, input: unknown, apiId?: string): Promise<RequestResult> {
  return toolResponse(operationId, await runServiceTool(serviceId, operationId, input, apiId));
}

async function fetchPublisher(url: URL, headers: Record<string, string> | undefined): Promise<ResponsePreview> {
  const response = await fetch(url, { headers, cache: "no-store", redirect: "manual", signal: AbortSignal.timeout(15_000) });
  const reader = response.body?.getReader();
  const decoder = new TextDecoder();
  let body = "";
  let remaining = MAX_RESPONSE_PREVIEW_SIZE;
  let truncated = false;
  if (reader) {
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        body += decoder.decode(value.subarray(0, remaining), { stream: true });
        if (value.length > remaining) {
          truncated = true;
          await reader.cancel();
          break;
        }
        remaining -= value.length;
      }
      body += decoder.decode();
    } finally {
      reader.releaseLock();
    }
  }
  return { ...responsePreview(body, truncated), status: response.status };
}

export async function runRequestExample(apiId: string, kind: RequestKind, input: string): Promise<RequestResult> {
  const outcome = await runAction<RequestResult>(async () => {
    const t = await getT();
    const api = typeof apiId === "string" ? findApi(apiId) : null;
    if (!api || (kind !== "mcp" && kind !== "publisher")) throw new Error("NOT_FOUND");

    let fields: Record<string, unknown>;
    try {
      if (typeof input !== "string" || input.length > 16_384) throw new Error("Invalid input length");
      fields = argumentsSchema.parse(JSON.parse(input));
    } catch {
      return { ok: false, error: t("Enter a valid JSON object with up to 16,384 characters.") };
    }

    const reference = hongKongApiReferences[api.id];
    if (kind === "mcp" && reference) {
      const entry = apiToolEntries(api).find(({ service, tool, operation }) => service.id === reference.service
        && tool.name === reference.call.name && (!tool.operations || operation.name === reference.call.arguments.action));
      if (entry) {
        if (entry.tool.operations && fields.action !== entry.operation.name) {
          return { ok: false, error: t("Use the action shown in the request example.") };
        }
        return toolResponse(entry.operation.name, await runApiTool(api.id, entry.operation.name, fields));
      }
    }

    const user = await getCurrentUser();
    let request: PreparedRequest;
    if (kind === "mcp") {
      const service = reference && api.services.includes(reference.service) ? serviceById.get(reference.service) : undefined;
      if (!service || !reference) throw new Error("NOT_FOUND");
      const exposed = user ? exposedServices([service], await getExposure(user.id))[0] : service;
      const tool = exposed?.tools.find((candidate) => candidate.name === reference.call.name);
      if (!exposed || !tool) return { ok: false, error: t("Enable this tool in your MCP settings to run this request.") };
      if (tool.operations && fields.action !== reference.call.arguments.action) {
        return { ok: false, error: t("Use the action shown in the request example.") };
      }
      const args = tool.inputSchema.parse(fields);
      request = { service: service.id, tool: tool.name, send: async () => responsePreview(JSON.stringify(await executeTool(exposed, tool, args))) };
    } else {
      const example = publisherExample(api, reference ? [] : await activeDatasets(api.datasets), t.locale);
      if (!example) throw new Error("NOT_FOUND");
      const url = publisherRequestUrl(example.request);
      for (const [name, value] of Object.entries(querySchema.parse(fields))) {
        if (!example.fromPublisher || !url.searchParams.has(name)) return { ok: false, error: t("Use the query parameters shown in the request example.") };
        if (url.searchParams.get(name) !== value) url.searchParams.set(name, value);
      }
      request = { service: api.id, tool: "publisher_request", send: () => fetchPublisher(url, example.request.headers) };
    }

    let caller: CallerContext;
    let remaining: number | undefined;
    if (user) {
      caller = { userId: user.id, apiKeyId: null, scopes: [request.service], channel: "web" };
    } else {
      const config = freeChatConfig();
      if (!config.enabled) return { ok: false, error: t("Sign in to run this request."), signIn: true };
      const [jar, requestHeaders] = await Promise.all([cookies(), headers()]);
      const existing = jar.get(GUEST_COOKIE)?.value;
      const guest = existing || crypto.randomUUID();
      const subjects = subjectsFor(guest, clientAddress(requestHeaders));
      if (!existing) jar.set(GUEST_COOKIE, guest, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: 60 * 60 * 24 * 365, path: "/" });
      const { allowed, quota } = await consumeFreeMessage({ guest: subjects.guest!, ip: subjects.ip }, config);
      remaining = quota.remaining;
      if (!allowed) return { ok: false, error: t("You've used today's free requests. Sign in to continue."), signIn: true, remaining };
      caller = { userId: subjects.guest!, guest: true, apiKeyId: null, scopes: [request.service], channel: "free" };
    }

    let data: ResponsePreview | undefined;
    const result = await meterToolCall(caller, { service: request.service, tool: request.tool }, async () => {
      data = await request.send();
      if (data.status !== undefined && (data.status < 200 || data.status >= 300)) {
        throw new UpstreamError("upstream_http", "HTTP " + data.status, data.status);
      }
      return null;
    });
    if (data) return { ok: true, data, remaining };
    return { ok: false, error: result.content[0]?.text ?? t("Something went wrong. Please try again."), remaining };
  });
  return outcome.ok ? outcome.data : outcome;
}
