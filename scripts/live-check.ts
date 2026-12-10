/**
 * Calls every MCP tool against its real upstream, then renders each result in
 * the service's MCP App in Chromium. Inputs live in mcp/live-checks.ts.
 *
 *   bun run live-check [--state <file>] [--threshold <n>] [--only <service|tool>[,...]] [--no-apps] [--attempts <n>]
 *
 * With --state, failures are counted across runs in that JSON file. A check
 * that fails --threshold runs in a row (default 1) is reported to Telegram
 * once, and again when it recovers. Telegram needs TELEGRAM_BOT_TOKEN and
 * TELEGRAM_CHAT_ID; without them the report is only printed. Exits 1 when any
 * check failed in this run. CHROMIUM_PATH overrides the browser Playwright launches.
 */
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { chromium, type Browser } from "@playwright/test";
import { services } from "@/generated/registry";
import { liveCases, type CallTool } from "@/mcp/live-checks";
import { appHtml, appStructuredContent, hasApp } from "@/lib/mcp/apps";
import { executeTool, type ToolResult } from "@/lib/mcp/runtime";
import type { ServiceDefinition, ToolDefinition, ToolInput } from "@/lib/mcp/types";
import { prepareNotifications, acknowledgeNotifications, type State, type Check } from "./live-check-notifications";
import { retryCheck } from "./live-check-retry";
import { callTelegram, splitMessage } from "@/lib/telegram/api";

const { values: args } = parseArgs({
  options: {
    state: { type: "string" },
    threshold: { type: "string", default: "1" },
    attempts: { type: "string", default: "3" },
    only: { type: "string", multiple: true },
    "no-apps": { type: "boolean", default: false },
  },
});
const threshold = Number(args.threshold);
if (!Number.isInteger(threshold) || threshold < 1) throw new Error("--threshold must be a positive integer");
// --only may repeat or hold a comma-separated list.
const only = new Set((args.only ?? []).flatMap((value) => value.split(",")).map((value) => value.trim()).filter(Boolean));

const ATTEMPTS = Number(args.attempts);
if (!Number.isInteger(ATTEMPTS) || ATTEMPTS < 1 || ATTEMPTS > 10) throw new Error("--attempts must be an integer between 1 and 10");
const TIMEOUT_MS = 45_000;

const toolsByName = new Map(services.flatMap((service) => service.tools.flatMap((tool) => [tool, ...(tool.operations ?? [])]).map((tool) => [tool.name, { service, tool }] as const)));

function withTimeout<T>(promise: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const timeout = new Promise<never>((_, reject) => (timer = setTimeout(() => reject(new Error(`${what} timed out after ${ms / 1000}s`)), ms)));
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error)).slice(0, 500);

const callTool: CallTool = (name, input) => {
  const entry = toolsByName.get(name);
  if (!entry) throw new Error(`No tool named ${name}`);
  return withTimeout(executeTool(entry.service, entry.tool, input), TIMEOUT_MS, name);
};

/** One attempt: resolve the input, call the tool, apply the case's check. */
async function attempt(tool: ToolDefinition): Promise<{ input: ToolInput; result: ToolResult } | { skipReason: string }> {
  const testCase = liveCases[tool.name];
  if (!testCase) throw new Error(`No live check input in mcp/live-checks.ts`);
  const input = typeof testCase.input === "function" ? await testCase.input(callTool) : testCase.input;
  let result: ToolResult;
  try {
    result = await callTool(tool.name, input);
  } catch (error) {
    if (testCase.skipOn?.(error)) return { skipReason: message(error) };
    throw error;
  }
  const problem = testCase.check?.(result);
  if (problem) throw new Error(problem);
  return { input, result };
}

async function runTool(service: ServiceDefinition, tool: ToolDefinition) {
  const started = Date.now();
  const id = `tool:${tool.name}`;
  try {
    const { value, attempts } = await retryCheck(() => attempt(tool), {
      attempts: ATTEMPTS,
      delayMs: 2_000,
      onRetry: (attempt, error, delay) => console.warn(`RETRY tool:${tool.name}: attempt ${attempt}/${ATTEMPTS} failed — ${message(error)}; retrying in ${delay / 1000}s`),
    });
    const check = { id, service: service.id, ms: Date.now() - started };
    if ("skipReason" in value) return { check: { ...check, ok: null, skipReason: value.skipReason } satisfies Check };
    if (attempts > 1) console.log(`RECOVERED ${id} on attempt ${attempts}/${ATTEMPTS}`);
    return { check: { ...check, ok: true } satisfies Check, ...value };
  } catch (error) {
    return { check: { id, service: service.id, ok: false, error: `${message(error)} (after ${ATTEMPTS} attempts)`, ms: Date.now() - started } satisfies Check };
  }
}

/** A minimal MCP Apps host: answers the handshake, then pushes the tool input and result. */
function hostPage(html: string, input: ToolInput, result: unknown) {
  const srcdoc = html.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
  const payload = JSON.stringify({ input, result }).replace(/</g, "\\u003c");
  return `<!doctype html><html><body>
<iframe id="view" sandbox="allow-scripts" style="width:420px;height:800px;border:0" srcdoc="${srcdoc}"></iframe>
<script>
const { input, result } = ${payload};
const frame = document.getElementById("view");
const send = (message) => frame.contentWindow.postMessage({ jsonrpc: "2.0", ...message }, "*");
window.addEventListener("message", (event) => {
  if (event.source !== frame.contentWindow) return;
  const message = event.data || {};
  if (message.method === "ui/initialize") {
    send({ id: message.id, result: { protocolVersion: message.params.protocolVersion, hostInfo: { name: "live-check", version: "1" }, hostCapabilities: {}, hostContext: { theme: "light", locale: "en" } } });
  } else if (message.method === "ui/notifications/initialized") {
    send({ method: "ui/notifications/tool-input", params: { arguments: input } });
    send({ method: "ui/notifications/tool-result", params: result });
  } else if (message.id !== undefined && message.method) {
    send({ id: message.id, result: {} });
  }
});
</script></body></html>`;
}

async function runApp(browser: Browser, service: ServiceDefinition, tool: ToolDefinition, input: ToolInput, result: ToolResult): Promise<Check> {
  const started = Date.now();
  const id = `app:${tool.name}`;
  const page = await browser.newPage();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (entry) => {
    // Images an upstream no longer serves aren't the app's fault.
    if (entry.type() === "error" && !entry.text().startsWith("Failed to load resource")) errors.push(entry.text());
  });
  try {
    const callResult = {
      content: [{ type: "text", text: JSON.stringify(result) }],
      structuredContent: appStructuredContent(service, tool, input)(result),
    };
    await page.setContent(hostPage(appHtml(service), input, callResult));
    const root = page.frameLocator("#view").locator("#app");
    await root.and(page.frameLocator("#view").locator('[data-status="ready"]')).waitFor({ timeout: 15_000 });
    // Console events arrive asynchronously; give a render error time to surface.
    await page.waitForTimeout(300);
    if ((await root.innerText()).trim() === "") errors.push("Rendered nothing");
    return { id, service: service.id, ok: errors.length === 0, error: errors.length ? errors.join("; ").slice(0, 500) : undefined, ms: Date.now() - started };
  } catch (caught) {
    return { id, service: service.id, ok: false, error: [message(caught), ...errors].join("; ").slice(0, 500), ms: Date.now() - started };
  } finally {
    await page.close();
  }
}

// ---------------------------------------------------------------- run

const selected = services
  .map((service) => ({ service, tools: service.tools.flatMap((tool) => [tool, ...(tool.operations ?? [])]).filter((tool) => only.size === 0 || only.has(service.id) || only.has(tool.name)) }))
  .filter((entry) => entry.tools.length > 0);
if (selected.length === 0) throw new Error(`Nothing matches --only ${[...only].join(",")}`);

const browser = args["no-apps"] ? null : await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
const checks: Check[] = [];

// Services run in parallel; a service's tools run one at a time to go easy on its upstream.
await Promise.all(
  selected.map(async ({ service, tools }) => {
    for (const tool of tools) {
      const run = await runTool(service, tool);
      checks.push(run.check);
      if (browser && "result" in run && hasApp(service, tool)) {
        checks.push(await runApp(browser, service, tool, run.input, run.result));
      }
    }
  }),
);
await browser?.close();

checks.sort((a, b) => a.id.localeCompare(b.id));
const failed = checks.filter((check) => check.ok === false);
const skipped = checks.filter((check) => check.ok === null).length;
const executed = checks.length - skipped;
const totals = `${executed - failed.length}/${executed} checks passed${skipped ? `, ${skipped} skipped` : ""}`;
for (const check of checks) {
  const status = check.ok === null ? "SKIP" : check.ok ? "ok  " : "FAIL";
  const detail = check.error ?? check.skipReason;
  console.log(`${status} ${check.id} (${check.ms} ms)${detail ? ` — ${detail}` : ""}`);
}
console.log(`\n${totals}.`);

// ---------------------------------------------------------------- state across runs

const statePath = args.state;
const state: State = statePath && existsSync(statePath) ? JSON.parse(readFileSync(statePath, "utf8")) : {};
const { alerts, recovered } = prepareNotifications(state, checks, threshold, new Date().toISOString());
for (const check of failed) {
  const entry = state[check.id];
  if (entry.alerted) console.log(`Telegram suppressed: ${check.id} was already reported; waiting for recovery.`);
  else if (entry.failures < threshold) console.log(`Telegram pending: ${check.id} has failed ${entry.failures}/${threshold} consecutive runs.`);
}
// A partial run (--only) leaves other checks' counts alone; a full run drops checks that no longer exist.
if (only.size === 0) for (const id of Object.keys(state)) if (!checks.some((check) => check.id === id)) delete state[id];

// ---------------------------------------------------------------- report

const escape = (text: string) => text.replace(/[&<>]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[char]!);
const runUrl = process.env.GITHUB_RUN_ID ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}` : null;

function report() {
  const lines: string[] = [];
  if (alerts.length) {
    lines.push(`🔴 <b>mcprouter live check: ${alerts.length} failing</b> (${threshold}+ runs in a row)`);
    for (const alert of alerts) lines.push(`• <code>${escape(alert.id)}</code> (${escape(alert.service)}), since ${alert.since.slice(0, 16).replace("T", " ")} UTC\n  ${escape(alert.error)}`);
  }
  if (recovered.length) {
    if (lines.length) lines.push("");
    lines.push(`🟢 <b>Recovered: ${recovered.length}</b>`);
    for (const check of recovered) lines.push(`• <code>${escape(check.id)}</code> (${escape(check.service)}) after ${check.failures} failed runs`);
  }
  if (runUrl) lines.push("", `<a href="${runUrl}">Workflow run</a>`);
  return lines.join("\n");
}

const configured = Boolean(process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_CHAT_ID);
console.log(`Telegram: ${configured ? "configured" : "missing TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID"}; threshold ${threshold} consecutive failed runs; ${alerts.length} new alerts, ${recovered.length} recoveries.`);
let notified = true;
if (alerts.length || recovered.length) {
  const text = report();
  console.log(`\n${text}`);
  const botToken = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;
  let sent = false;
  if (!botToken || !chatId) {
    notified = false;
    console.warn("TELEGRAM_BOT_TOKEN or TELEGRAM_CHAT_ID is not set; not notifying.");
  } else {
    try {
      for (const part of splitMessage(text)) {
        await callTelegram({ botToken }, "sendMessage", { chat_id: chatId, text: part, parse_mode: "HTML", link_preview_options: { is_disabled: true } });
      }
      sent = true;
    } catch (error) {
      notified = false;
      console.error("Telegram notification failed:", error);
    }
  }
  // Without acknowledgement, both alerts and recoveries remain pending next run.
  if (sent) {
    acknowledgeNotifications(state, alerts, recovered);
    console.log(`Telegram delivered: ${alerts.length} failures, ${recovered.length} recoveries.`);
  }
}

if (statePath) writeFileSync(statePath, `${JSON.stringify(state, null, 2)}\n`);

if (process.env.GITHUB_STEP_SUMMARY) {
  const rows = checks.map((check) => {
    const streak = state[check.id]?.failures;
    const status = check.ok === null ? "⏭️" : check.ok ? "✅" : "❌";
    const detail = (check.error ?? check.skipReason ?? "").replace(/\|/g, "\\|").replace(/\n/g, " ");
    return `| ${status} | \`${check.id}\` | ${check.service} | ${streak ?? ""} | ${detail} |`;
  });
  appendFileSync(
    process.env.GITHUB_STEP_SUMMARY,
    [`## Live check: ${totals}`, "", "| | Check | Service | Failed runs in a row | Details |", "|---|---|---|---|---|", ...rows, ""].join("\n"),
  );
}

process.exit(failed.length > 0 || !notified ? 1 : 0);
