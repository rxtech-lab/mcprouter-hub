"use client";

import { Play } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/m3/button";
import { SnackbarProvider } from "@/components/m3/snackbar";
import { SelectField } from "@/components/m3/text-field";
import { NativeDialog } from "@/components/native-dialog";
import type { ApiToolOption } from "@/lib/api-tool-apps";
import { useT } from "@/lib/i18n/client";
import type { ToolInput } from "@/lib/mcp/types";
import { ToolFields, toolFormInput } from "./tool-fields";
import { ApiToolResult, useToolRequest, type AppResult } from "./tool-result";

function setOpenTool(id: string | null) {
  const url = new URL(window.location.href);
  if (id) {
    url.searchParams.delete("playground");
    url.searchParams.delete("response");
    url.searchParams.set("tool", id);
  } else {
    url.searchParams.delete("tool");
  }
  window.history.replaceState(null, "", url);
}

function ToolForm({ apiId, tool, previous, pending, setPending, onResult }: {
  apiId: string; tool: ApiToolOption; previous?: ToolInput; pending: boolean; setPending: (pending: boolean) => void;
  onResult: (result: AppResult) => void;
}) {
  const t = useT();
  const run = useToolRequest({ kind: "api", id: apiId });

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const input = toolFormInput(event.currentTarget, tool.fields);
    const url = window.location.href;
    setPending(true);
    const response = await run(tool.id, input);
    setPending(false);
    if (response.ok && window.location.href === url) onResult({ tool, callId: crypto.randomUUID(), ...response.data });
  }

  return (
    <form onSubmit={submit} className="mt-5">
      <fieldset disabled={pending} className="grid gap-4 sm:grid-cols-2">
        <ToolFields fields={tool.fields} values={previous} />
      </fieldset>
      <div className="mt-6 flex justify-end gap-2">
        <Button variant="text" disabled={pending} onClick={() => setOpenTool(null)}>{t("Cancel")}</Button>
        <Button type="submit" disabled={pending} icon={<Play size={16} aria-hidden />}>{t("Run tool")}</Button>
      </div>
    </form>
  );
}

export function ApiToolPlayground({ apiId, tools }: { apiId: string; tools: [ApiToolOption, ...ApiToolOption[]] }) {
  const t = useT();
  const search = useSearchParams();
  const sectionRef = useRef<HTMLElement>(null);
  const [result, setResult] = useState<AppResult | null>(null);
  const [pending, setPending] = useState(false);
  const activeTool = search.has("playground") ? undefined : tools.find(({ id }) => id === search.get("tool"));
  const previous = result && activeTool?.id === result.tool.id ? result.input : undefined;
  const callId = result?.callId;
  useEffect(() => {
    if (callId) sectionRef.current?.scrollIntoView({ block: "start" });
  }, [callId]);

  return (
    <section ref={sectionRef} id="try-api" className="mt-8 scroll-mt-24" aria-labelledby="try-api-title">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 rounded-xl bg-surface-container-low p-4 md:p-5">
        <div>
          <h2 id="try-api-title" className="type-title-large">{t("Try this API")}</h2>
          {!result ? <p className="mt-1 type-body-medium text-on-surface-variant">{t("Run a tool to see live results here.")}</p> : null}
        </div>
        <Button variant="tonal" icon={<Play size={16} aria-hidden />} aria-haspopup="dialog" onClick={() => setOpenTool((result?.tool ?? tools[0]).id)}>{t("Run tool")}</Button>
      </div>
      {result ? (
        <ApiToolResult scope={{ kind: "api", id: apiId }} tools={tools} result={result} onRefresh={({ data }) => {
          setResult((current) => current?.callId === result.callId ? { ...current, ...data } : current);
        }}
        />
      ) : null}
      {activeTool ? (
        <NativeDialog title={t("Run tool")} onClose={() => { if (!pending) setOpenTool(null); }}>
          {tools.length > 1 ? (
            <SelectField label={t("Tool")} value={activeTool.id} onChange={(event) => setOpenTool(event.target.value)} disabled={pending}>
              {tools.map(({ id, title }) => <option key={id} value={id}>{title}</option>)}
            </SelectField>
          ) : <h3 className="type-title-medium">{activeTool.title}</h3>}
          <p className="mt-2 type-body-medium text-on-surface-variant">{activeTool.description}</p>
          <p className="mt-2 type-body-small text-on-surface-variant">{t("Each run uses one request from your plan or daily free allowance.")}</p>
          <SnackbarProvider>
            <ToolForm key={activeTool.id} apiId={apiId} tool={activeTool} previous={previous} pending={pending} setPending={setPending} onResult={(next) => {
              setResult(next);
              setOpenTool(null);
            }} />
          </SnackbarProvider>
        </NativeDialog>
      ) : null}
    </section>
  );
}
