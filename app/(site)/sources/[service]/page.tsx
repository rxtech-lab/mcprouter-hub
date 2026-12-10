import { seoMetadata } from "@/lib/seo";
import { serviceContent } from "@/lib/service-content";
import { localizedHref } from "@/lib/i18n/routing";
import { getLocale } from "@/lib/i18n/server";
import { SeoBreadcrumbs } from "@/components/seo-breadcrumbs";
import { ArrowRight, ChevronRight, KeyRound, MessageSquareText } from "lucide-react";
import Link from "@/components/localized-link";
import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { ButtonLink } from "@/components/m3/button";
import { ServiceIcon } from "@/components/service-icon";
import manifest from "@/generated/manifest.json";
import { appToolOption, serviceToolOptions } from "@/lib/api-tool-apps";
import { serviceApis } from "@/lib/apis";
import { getT } from "@/lib/i18n/server";
import { findService, serviceDatasets } from "@/lib/sources";
import { DatasetItem } from "../dataset-item";
import { ServiceToolRequest } from "../api/[id]/request-playground";
import { ApiDialog, ApiToolButton } from "../apis/api-dialog";

export async function generateMetadata({ params, searchParams }: PageProps<"/sources/[service]">): Promise<Metadata> {
  const service = findService((await params).service);
  if (!service) return {};
  const t = await getT();
  const metadata = await seoMetadata(`${t(serviceContent[service.id]?.title ?? service.title)}${serviceContent[service.id] ? "" : " MCP"}`, t(service.description), `/sources/${service.id}`);
  return (await searchParams).tool === undefined ? metadata : { ...metadata, robots: { index: false, follow: true } };
}

export default async function ServicePage({ params, searchParams }: PageProps<"/sources/[service]">) {
  const id = (await params).service;
  const service = findService(id);
  if (!service) notFound();
  const path = `/sources/${service.id}`;
  const query = await searchParams;
  const currentQuery = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    for (const item of Array.isArray(value) ? value : value === undefined ? [] : [value]) currentQuery.append(key, item);
  }
  if (service.id !== id) permanentRedirect(localizedHref(`${path}${currentQuery.size ? `?${currentQuery}` : ""}`, await getLocale()));
  const index = manifest.services.indexOf(service);
  const rows = await serviceDatasets(service.datasets);
  const apis = serviceApis(service.id);
  const t = await getT();
  const editorial = serviceContent[service.id];
  const title = t(editorial?.title ?? service.title);
  const tools = service.tools.some(({ name }) => name === query.tool) ? serviceToolOptions(service.id, t.locale) : [];
  const [chosen, ...choices] = tools.filter(({ toolName }) => toolName === query.tool);
  const chatOpen = !chosen && query.chat === "1";
  for (const key of ["chat", "fullscreen", "panel", "minimized", "tool", "operation", "response"]) currentQuery.delete(key);
  const closeHref = `${path}${currentQuery.size ? `?${currentQuery}` : ""}`;
  function openHref(key: "tool" | "chat", value: string) {
    const next = new URLSearchParams(currentQuery);
    next.set(key, value);
    return `${path}?${next}`;
  }

  return (
    <>
      <SeoBreadcrumbs items={[{ name: "MCPRouter", href: "/" }, { name: t("Data sources"), href: "/sources" }, { name: title, href: `/sources/${service.id}` }]} />
      <section className="flex flex-col gap-6 rounded-xl bg-surface-container-low p-6 md:flex-row md:items-center md:p-8">
        <ServiceIcon id={service.id} index={index} size="lg" />
        <div className="min-w-0 flex-1">
          <h1 className="type-headline-large">{title}</h1>
          <p className="mt-2 max-w-2xl type-body-large text-on-surface-variant">{t(service.description)}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {service.tools.length ? <ButtonLink href={openHref("chat", "1")} scroll={false} icon={<MessageSquareText size={18} />}>{t("Chat")}</ButtonLink> : null}
          <ButtonLink href="/keys" variant="outlined" icon={<KeyRound size={18} />}>{t("Get an API key")}</ButtonLink>
        </div>
      </section>

      <section className="mt-10 max-w-3xl">
        <h2 className="type-title-large">{t("Use this MCP service")}</h2>
        <p className="mt-2 type-body-large text-on-surface-variant">{t("Connect a supported AI client, then ask a question. Your assistant uses the tools below to request data from the source.")}</p>
        <Link href="/guides" className="mt-3 inline-block type-label-large text-primary hover:underline">{t("Setup guides")}</Link>
        {editorial ? <>
          <h2 className="mt-6 type-title-large">{t("Example questions")}</h2>
          <ul className="mt-3 list-disc space-y-2 pl-5 type-body-large">{editorial.examples.map((example) => <li key={example}>{t(example)}</li>)}</ul>
          <h2 className="mt-6 type-title-large">{t("Data freshness and limitations")}</h2>
          <p className="mt-2 type-body-large text-on-surface-variant">{t(editorial.limitation)}</p>
        </> : null}
        <p className="mt-4 type-body-medium text-on-surface-variant">{t("Results come from upstream providers and may be cached. Check timestamps in the returned data. MCPRouter by RxLab is an independent service.")}</p>
      </section>

      <section className="mt-10">
        <h2 className="mb-1 type-title-large">{t("Tools")}</h2>
        <p className="mb-4 type-body-medium text-on-surface-variant">{t("Select a tool to test its request.")}</p>
        <ul className="stagger grid gap-3 md:grid-cols-2">
          {service.tools.map((tool) => (
            <li key={tool.name}>
              <Link href={openHref("tool", tool.name)} prefetch={false} scroll={false} aria-haspopup="dialog"
                className="state-layer flex h-full flex-col gap-2 rounded-lg bg-surface-container-low p-4 hover:bg-surface-container">
                <span className="flex items-start justify-between gap-2">
                  <code className="min-w-0 rounded-xs bg-secondary-container px-2 py-0.5 font-mono text-[13px] text-on-secondary-container [overflow-wrap:anywhere]">{tool.name}</code>
                  <ChevronRight size={18} aria-hidden className="shrink-0 text-on-surface-variant" />
                </span>
                <p className="type-body-medium text-on-surface-variant">{tool.description}</p>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <section className="mt-10">
        <h2 className="mb-1 type-title-large">{t("APIs")}</h2>
        <p className="mb-4 type-body-medium text-on-surface-variant">{t("Upstream APIs this service implements, by their tracker id.")}</p>
        <ul className="stagger grid gap-3 md:grid-cols-2">
          {apis.map((api) => (
            <li key={api.id}>
              {/* A document navigation replaces SSR metadata even before its hydration finishes. */}
              <a href={localizedHref(`/sources/api/${api.id}`, t.locale)} className="state-layer flex h-full items-center gap-3 rounded-lg border border-outline-variant p-4 text-on-surface">
                <code className="shrink-0 rounded-xs bg-surface-container-high px-2 py-0.5 font-mono text-[13px] text-on-surface-variant">{api.id}</code>
                <span className="min-w-0 flex-1 type-title-small">{api.title}</span>
                <ChevronRight size={18} className="shrink-0 text-on-surface-variant" />
              </a>
            </li>
          ))}
        </ul>
      </section>

      <section className="mt-10">
        <h2 className="mb-1 type-title-large">{t("Source datasets")}</h2>
        <p className="mb-4 type-body-medium text-on-surface-variant">{t("Published on DATA.GOV.HK and fetched live when a tool is called.")}</p>
        <ul className="flex flex-col gap-3">
          {rows.map((row) => <DatasetItem key={row.id} dataset={row} showProvider />)}
        </ul>
      </section>

      <div className="mt-10">
        <ButtonLink href="/sources/providers" variant="text">
          {t("Browse every DATA.GOV.HK provider")} <ArrowRight size={16} />
        </ButtonLink>
      </div>
      {chosen ? <ServiceToolRequest key={chosen.toolName} serviceId={service.id} choices={[chosen, ...choices]} appTools={tools.filter(appToolOption)} closeHref={closeHref} /> : null}
      {chatOpen && service.tools.length ? (
        <ApiDialog apiId={service.id} serviceId={service.id} title={service.title} description={service.description} closeHref={closeHref} canChat>
          <section>
            <h3 className="mb-2 type-title-medium">{t("Available tools")}</h3>
            <ul className="flex flex-col gap-2">
              {service.tools.map((tool) => (
                <li key={tool.name} className="rounded-md border border-outline-variant p-3">
                  <ApiToolButton name={tool.name} />
                  <p className="mt-1 type-body-small text-on-surface-variant">{tool.description}</p>
                </li>
              ))}
            </ul>
          </section>
          <section className="mt-5">
            <h3 className="mb-2 type-title-medium">{t("Display tools")}</h3>
            <div className="flex flex-wrap gap-3"><ApiToolButton name="show_ui" /><ApiToolButton name="show_tool_ui" /><ApiToolButton name="show_map" /></div>
          </section>
        </ApiDialog>
      ) : null}
    </>
  );
}
