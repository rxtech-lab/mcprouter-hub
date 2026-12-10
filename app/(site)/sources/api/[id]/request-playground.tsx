"use client";

import { Play } from "lucide-react";
import dynamic from "next/dynamic";
import { useRouter, useSearchParams } from "next/navigation";
import { Tabs } from "radix-ui";
import { useMemo, useRef, useState, type FormEvent, type RefObject } from "react";
import { Button, ButtonLink } from "@/components/m3/button";
import { Badge } from "@/components/m3/chip";
import { CodeBlock } from "@/components/m3/code-block";
import { SnackbarProvider, useSnackbar } from "@/components/m3/snackbar";
import { SelectField, TextField } from "@/components/m3/text-field";
import { NativeDialog } from "@/components/native-dialog";
import { responsePreview } from "@/lib/api-response-preview";
import type { ApiToolOption, ToolOption } from "@/lib/api-tool-apps";
import { useT } from "@/lib/i18n/client";
import { localizedHref } from "@/lib/i18n/routing";
import type { ToolInput } from "@/lib/mcp/types";
import { runRequestExample, runServiceRequest, type RequestKind, type RequestResponse, type RequestResult } from "./request-action";
import type { ToolRunScope } from "./tool-action";
import { ToolFields, toolFormInput } from "./tool-fields";
import { ApiToolResult } from "./tool-result";

const JsonRequestEditor = dynamic(() => import("./json-request-editor"), {
  ssr: false,
  loading: () => <div className="h-36 animate-pulse rounded-xs bg-surface-container-highest" aria-hidden />,
});

type Request = { kind: "mcp"; tool: string; args: Record<string, unknown>; appTools: ApiToolOption[] }
  | { kind: "publisher"; endpoint: string; query: Record<string, string> };

type ToolSelection = { serviceId: string; choices: [ToolOption, ...ToolOption[]]; appTools: ApiToolOption[]; apiId?: string };
type ServiceRequest = { kind: "service"; tool: ToolOption } & ToolSelection;

function setPlayground(kind: RequestKind | null) {
  const url = new URL(window.location.href);
  url.searchParams.delete("response");
  url.searchParams.delete("operation");
  if (kind) {
    url.searchParams.delete("tool");
    url.searchParams.set("playground", kind);
  } else {
    url.searchParams.delete("playground");
  }
  window.history.replaceState(null, "", url);
}

function selectOperation(id: string) {
  const url = new URL(window.location.href);
  url.searchParams.set("operation", id);
  url.searchParams.delete("response");
  window.history.replaceState(null, "", url);
}

function RawResponse({ response }: { response: RequestResponse }) {
  const t = useT();
  const { body, json, truncated } = response.app ? responsePreview(response.body) : response;
  return (
    <>
      {body ? (
        <div className="max-h-[42dvh] overflow-y-auto rounded-sm">
          <CodeBlock code={body} what={t("Copied")} label={json ? "JSON" : t("Response body")}
            language={json && body.length <= 20_000 ? "json" : undefined} wrap />
        </div>
      ) : <p className="type-body-medium text-on-surface-variant">{t("The response has no body.")}</p>}
      {truncated ? <p className="mt-2 type-body-small text-on-surface-variant">{t("Showing the beginning of the response.")}</p> : null}
    </>
  );
}

const responseTab = "state-layer relative flex h-12 min-w-24 cursor-pointer items-center justify-center px-4 type-title-small text-on-surface-variant transition-colors duration-200 data-[state=active]:text-primary after:absolute after:inset-x-3 after:bottom-0 after:h-[3px] after:origin-center after:scale-x-0 after:rounded-t-full after:bg-primary after:transition-transform after:duration-200 data-[state=active]:after:scale-x-100";

function ResponseViews({ scope, tools, response, onRefresh }: {
  scope: ToolRunScope; tools: ApiToolOption[]; response: RequestResponse;
  onRefresh: (callId: string, body: string, remaining?: number) => void;
}) {
  const t = useT();
  const params = useSearchParams();
  const output = useMemo(() => ({ content: [{ type: "text" as const, text: response.body }] }), [response.body]);
  const { app } = response;
  const tool = app && tools.find(({ id }) => id === app.toolId);
  const raw = <RawResponse response={response} />;
  if (!app || !tool) return raw;

  return (
    <Tabs.Root value={params.get("response") === "raw" ? "raw" : "ui"} onValueChange={(value) => {
      const url = new URL(window.location.href);
      url.searchParams.set("response", value);
      window.history.replaceState(null, "", url);
    }}>
      <Tabs.List aria-label={t("Response")} className="flex gap-2 border-b border-outline-variant">
        <Tabs.Trigger className={responseTab} value="ui">{t("Tool UI")}</Tabs.Trigger>
        <Tabs.Trigger className={responseTab} value="raw">{t("Raw response")}</Tabs.Trigger>
      </Tabs.List>
      <Tabs.Content value="ui" forceMount className="mt-3 max-h-[50dvh] overflow-y-auto data-[state=inactive]:hidden">
        <ApiToolResult scope={scope} tools={tools} result={{ tool, callId: app.callId, input: app.input, output }}
          dataAction={false} fallback={<><p className="mb-2 type-body-medium text-on-surface-variant" role="status">{t("Tool UI unavailable")}</p>{raw}</>} onRefresh={({ data, remaining }) => {
            const body = data.output.content[0]?.text;
            if (body !== undefined) onRefresh(app.callId, body, remaining);
          }} />
      </Tabs.Content>
      <Tabs.Content value="raw" className="mt-3">{raw}</Tabs.Content>
    </Tabs.Root>
  );
}

function PlaygroundForm({ scopeId, request, signIn, close, runningRef }: {
  scopeId: string;
  request: Request | ServiceRequest;
  signIn: string;
  close: () => void;
  runningRef: RefObject<boolean>;
}) {
  const t = useT();
  const snackbar = useSnackbar();
  const [args, setArgs] = useState(() => request.kind === "mcp" ? JSON.stringify(request.args, null, 2) : "");
  const [query, setQuery] = useState(() => request.kind === "publisher" ? request.query : {});
  const [fieldValues, setFieldValues] = useState<ToolInput>();
  const [result, setResult] = useState<RequestResult>();
  const [editing, setEditing] = useState(true);
  const [pending, setPending] = useState(false);
  const response = result?.ok ? result.data : undefined;
  const error = result && !result.ok ? result : undefined;
  const status = response?.status;
  const httpError = status !== undefined && (status < 200 || status >= 300);
  const scope: ToolRunScope = request.kind === "service"
    ? { kind: "service", id: scopeId, apiId: request.apiId } : { kind: "api", id: scopeId };

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (runningRef.current || error?.signIn) return;
    runningRef.current = true;
    setPending(true);
    snackbar.show(t("Sending request…"), { tone: "progress" });
    let action: Promise<RequestResult>;
    if (request.kind === "service") {
      const input = toolFormInput(event.currentTarget, request.tool.fields);
      setFieldValues(input);
      action = runServiceRequest(scopeId, request.tool.id, input, request.apiId);
    } else {
      action = runRequestExample(scopeId, request.kind, request.kind === "mcp" ? args : JSON.stringify(query));
    }
    const outcome = await action.catch((): RequestResult => ({ ok: false, error: t("Something went wrong. Please try again.") }));
    setResult(outcome);
    runningRef.current = false;
    setPending(false);
    if (!outcome.ok) {
      snackbar.show(outcome.error, { tone: "error" });
      return;
    }
    setEditing(false);
    const status = outcome.data.status;
    if (status !== undefined && (status < 200 || status >= 300)) {
      snackbar.show(t("The publisher returned HTTP {status}.", { status }), { tone: "error" });
    } else {
      snackbar.show(t("Response received."), { tone: "success" });
    }
  }

  return (
    <>
      <div className="flex items-start gap-2">
        <Badge tone="primary">{request.kind === "publisher" ? "GET" : "tools/call"}</Badge>
        <code className="min-w-0 font-mono text-xs leading-6 [overflow-wrap:anywhere]">{request.kind === "publisher" ? request.endpoint : request.kind === "service" ? request.tool.toolName : request.tool}</code>
      </div>
      {editing ? (
        <form className="mt-4" onSubmit={submit}>
          <p className="mb-4 type-body-medium text-on-surface-variant">{t("Each run uses one request from your plan or daily free allowance.")}</p>
          <fieldset disabled={pending} className="grid gap-3 sm:grid-cols-2">
            {request.kind === "service" ? (
              <>
                {request.choices.length > 1 ? (
                  <SelectField label={request.choices.every(({ toolName }) => toolName === request.tool.toolName) ? t("Operation") : t("Tool")}
                    className="sm:col-span-2" value={request.tool.id} onChange={(event) => {
                      setFieldValues(undefined);
                      setResult(undefined);
                      selectOperation(event.target.value);
                    }}>
                    {request.choices.map(({ id, title }) => <option key={id} value={id}>{title}</option>)}
                  </SelectField>
                ) : null}
                <ToolFields key={request.tool.id} fields={request.tool.fields} values={fieldValues} />
              </>
            ) : request.kind === "mcp" ? (
              <div className="grid min-w-0 gap-1 sm:col-span-2">
                <span className="type-body-small text-on-surface-variant">{t("Arguments (JSON)")}</span>
                <JsonRequestEditor label={t("Arguments (JSON)")} defaultValue={args} onChange={setArgs} readOnly={pending} />
              </div>
            ) : Object.entries(query).map(([name, value]) => (
              <TextField key={name} label={name} name={name} type="text" value={value}
                onChange={(event) => setQuery({ ...query, [name]: event.target.value })} maxLength={1000} spellCheck={false} />
            ))}
          </fieldset>
          {error ? <p className="mt-3 type-body-medium text-error">{error.error}</p> : null}
          {result?.remaining !== undefined ? (
            <p className="mt-3 type-body-small text-on-surface-variant">{t("Free requests remaining today: {count}", { count: result.remaining })}</p>
          ) : null}
          <div className="mt-6 flex flex-wrap justify-end gap-2">
            <Button variant="text" disabled={pending} onClick={close}>{t("Close")}</Button>
            {error?.signIn ? <ButtonLink href={signIn}>{t("Sign in")}</ButtonLink> : (
              <Button type="submit" disabled={pending} icon={<Play size={16} aria-hidden />}>{t("Run request")}</Button>
            )}
          </div>
        </form>
      ) : response ? (
        <div className="mt-4 space-y-3 animate-fade-through">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="type-title-medium">{t("Response")}</h3>
            {status !== undefined ? <Badge tone={httpError ? "error" : "success"}>HTTP {status}</Badge> : null}
          </div>
          <ResponseViews scope={scope} tools={request.kind === "publisher" ? [] : request.appTools} response={response}
            onRefresh={(callId, body, remaining) => setResult((current) => current?.ok && current.data.app?.callId === callId
              ? { ...current, data: { ...current.data, body }, remaining } : current)} />
          {result?.remaining !== undefined ? (
            <p className="type-body-small text-on-surface-variant">{t("Free requests remaining today: {count}", { count: result.remaining })}</p>
          ) : null}
          <div className="flex flex-wrap justify-end gap-2 pt-3">
            <Button variant="text" onClick={close}>{t("Close")}</Button>
            <Button variant="tonal" onClick={() => setEditing(true)}>{t("Edit request")}</Button>
          </div>
        </div>
      ) : null}
    </>
  );
}

function RequestDialog({ scopeId, request, signIn, onClose }: {
  scopeId: string; request: Request | ServiceRequest; signIn: string; onClose: () => void;
}) {
  const t = useT();
  const runningRef = useRef(false);
  const close = () => { if (!runningRef.current) onClose(); };
  return (
    <NativeDialog title={t("Test request")} onClose={close}>
      <SnackbarProvider>
        <PlaygroundForm scopeId={scopeId} request={request} signIn={signIn} close={close} runningRef={runningRef} />
      </SnackbarProvider>
    </NativeDialog>
  );
}

function ToolRequestDialog({ selection, signIn, onClose }: { selection: ToolSelection; signIn: string; onClose: () => void }) {
  const params = useSearchParams();
  const tool = selection.choices.find(({ id }) => id === params.get("operation")) ?? selection.choices[0];
  return <RequestDialog scopeId={selection.serviceId} request={{ ...selection, kind: "service", tool }} signIn={signIn} onClose={onClose} />;
}

export function RequestPlayground({ apiId, request, signIn }: {
  apiId: string; request: Request | ({ kind: "service" } & ToolSelection); signIn: string;
}) {
  const t = useT();
  const params = useSearchParams();
  const kind = request.kind === "service" ? "mcp" : request.kind;
  const open = !params.has("tool") && params.get("playground") === kind;
  const close = () => setPlayground(null);
  return (
    <>
      <Button variant="tonal" aria-haspopup="dialog" icon={<Play size={16} aria-hidden />} onClick={() => setPlayground(kind)}>
        {t("Test request")}
      </Button>
      {open && (request.kind === "service"
        ? <ToolRequestDialog selection={{ ...request, apiId }} signIn={signIn} onClose={close} />
        : <RequestDialog scopeId={apiId} request={request} signIn={signIn} onClose={close} />)}
    </>
  );
}

export function ServiceToolRequest({ closeHref, ...selection }: ToolSelection & { closeHref: string }) {
  const t = useT();
  const router = useRouter();
  const params = useSearchParams();
  const next = localizedHref(`/sources/${selection.serviceId}?${params}`, t.locale);
  return <ToolRequestDialog selection={selection} signIn={`/login?${new URLSearchParams({ next })}`}
    onClose={() => router.replace(localizedHref(closeHref, t.locale), { scroll: false })} />;
}
