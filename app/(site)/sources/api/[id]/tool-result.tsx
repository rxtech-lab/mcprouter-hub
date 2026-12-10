"use client";

import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { ToolAppCard, type ToolAppCalls } from "@/components/agent/tool-app";
import { useSnackbar } from "@/components/m3/snackbar";
import type { ApiToolOption } from "@/lib/api-tool-apps";
import { useT } from "@/lib/i18n/client";
import type { ToolInput } from "@/lib/mcp/types";
import { runApiTool, runServiceTool, type ToolRunData, type ToolRunResult, type ToolRunScope } from "./tool-action";

export type AppResult = ToolRunData & { tool: ApiToolOption; callId: string };

export function useToolRequest(scope: ToolRunScope) {
  const t = useT();
  const router = useRouter();
  const snackbar = useSnackbar();

  return async (id: string, input: ToolInput) => {
    const progress = snackbar.show(t("Running"), { tone: "progress" });
    const request = scope.kind === "api" ? runApiTool(scope.id, id, input) : runServiceTool(scope.id, id, input, scope.apiId);
    const response = await request
      .catch((): ToolRunResult => ({ ok: false, error: t("Something went wrong. Please try again.") }));
    snackbar.dismiss(progress);
    if (!response.ok) {
      snackbar.show(response.error, { tone: "error", action: response.signIn ? {
        label: t("Sign in"),
        onClick: () => {
          const { pathname, search } = window.location;
          router.push(`/login?${new URLSearchParams({ next: pathname + search })}`);
        },
      } : undefined });
    }
    return response;
  };
}

export function ApiToolResult({ scope, tools, result, onRefresh, dataAction, fallback }: {
  scope: ToolRunScope; tools: ApiToolOption[]; result: AppResult; dataAction?: boolean; fallback?: ReactNode;
  onRefresh: (response: Extract<ToolRunResult, { ok: true }>) => void;
}) {
  const t = useT();
  const run = useToolRequest(scope);
  const { tool, callId, input, output } = result;
  const toolCalls: ToolAppCalls = {
    allowedTools: [...new Set(tools.map(({ toolName }) => toolName))],
    async callTool({ name, arguments: args = {} }) {
      const option = tools.find(({ id, toolName }) => name === toolName && (id === name || id === args.action));
      if (!option) return { isError: true, content: [{ type: "text", text: t("That item no longer exists.") }] };

      const response = await run(option.id, args);
      if (!response.ok) return { isError: true, content: [{ type: "text", text: response.error }] };
      if (option.id === tool.id && JSON.stringify(response.data.input) === JSON.stringify(input)) onRefresh(response);
      return response.data.output;
    },
  };

  return (
    <ToolAppCard
      key={callId}
      part={{ type: "dynamic-tool", state: "output-available", toolCallId: callId, toolName: tool.toolName,
        toolMetadata: { title: tool.title, app: tool.app }, input, output }}
      resourceUri={tool.app.resourceUri}
      toolCalls={toolCalls}
      dataAction={dataAction}
      fallback={fallback ?? <pre className="my-2 max-h-96 overflow-auto rounded-md bg-surface-container-low p-4 font-mono text-xs" aria-label={t("Result")}>{JSON.stringify(output.structuredContent ?? output, null, 2)}</pre>}
    />
  );
}
