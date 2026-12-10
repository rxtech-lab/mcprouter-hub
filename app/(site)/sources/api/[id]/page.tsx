import { notFound, permanentRedirect } from "next/navigation";
import { ButtonLink } from "@/components/m3/button";
import { Badge } from "@/components/m3/chip";
import { CodeBlock } from "@/components/m3/code-block";
import { SnackbarProvider } from "@/components/m3/snackbar";
import Link from "@/components/localized-link";
import { SeoBreadcrumbs } from "@/components/seo-breadcrumbs";
import manifest from "@/generated/manifest.json";
import { apiDescription, censusTableRequest, curlGet, hongKongApiReferences, mcpRequestExample } from "@/lib/api-reference";
import { apiDetailPath, API_KIND_LABELS, findApi, isIndexableApi, type ApiEntry } from "@/lib/apis";
import { packageMetadataUrl } from "@/lib/catalog/ckan";
import { getT } from "@/lib/i18n/server";
import { localizedHref } from "@/lib/i18n/routing";
import type { Translator } from "@/lib/i18n/translate";
import { seoMetadata, seoOrigin } from "@/lib/seo";
import { activeDatasets } from "@/lib/sources";
import { DatasetItem } from "../../dataset-item";

type Sources = Awaited<ReturnType<typeof activeDatasets>>;

function referenceCopy(api: ApiEntry, sources: Sources, t: Translator) {
  const reference = hongKongApiReferences[api.id];
  if (reference) return { title: t(reference.title), description: t(reference.description) };

  const source = sources.find(({ id }) => id === api.datasets[0]);
  const name = (t.locale === "zh-HK" && api.datasets.length === 1 && source?.titleTc?.trim()) || api.title;
  const title = api.kind === "api" && name.length < 68 && !/\bAPIs?\b/i.test(name) ? t("{title} API", { title: name }) : name;
  const notes = apiDescription(api);
  const description = notes && notes !== api.title
    ? notes
    : t("Find the source data and request details for {title}, published by {provider}.", { title: name, provider: api.provider });
  return { title, description };
}

export async function generateMetadata({ params }: PageProps<"/sources/api/[id]">) {
  const api = findApi((await params).id);
  if (!api) return {};
  const [sources, t] = await Promise.all([activeDatasets(api.datasets), getT()]);
  const { title, description } = referenceCopy(api, sources, t);
  const metadata = await seoMetadata(title, description, apiDetailPath(api.id));
  return { ...metadata, robots: { index: isIndexableApi(api, new Set(sources.map(({ id }) => id))), follow: true } };
}

export default async function ApiPage({ params }: PageProps<"/sources/api/[id]">) {
  const { id } = await params;
  const api = findApi(id);
  if (!api) notFound();
  const t = await getT();
  const path = apiDetailPath(api.id);
  if (api.id !== id) permanentRedirect(localizedHref(path, t.locale));

  const sources = await activeDatasets(api.datasets);
  const { title, description } = referenceCopy(api, sources, t);
  const services = manifest.services.filter((service) => api.services.includes(service.id));
  const reference = hongKongApiReferences[api.id];
  const exampleService = reference
    ? services.find((service) => service.id === reference.service && service.tools.some((tool) => tool.name === reference.call.name))
    : undefined;
  const mcpService = exampleService ?? services.find(({ tools }) => tools.length > 0);
  const mcpCall = exampleService ? reference?.call : undefined;
  const publisherRequest = reference?.upstream ?? sources.filter((source) => source.isApi)
    .map((source) => censusTableRequest(source.id, t.locale)).find(Boolean);
  const catalogueSource = sources.find(({ id }) => id === api.datasets[0]) ?? sources[0];
  const catalogueRequest = catalogueSource && curlGet(packageMetadataUrl(catalogueSource.id, t.locale === "zh-HK" ? "tc" : "en"));
  const providerRequest = publisherRequest ?? catalogueRequest;

  return (
    <>
      <SeoBreadcrumbs items={[{ name: "MCPRouter", href: "/" }, { name: t("APIs"), href: "/sources/apis" }, { name: title, href: path }]} />
      <header className="rounded-xl bg-surface-container-low p-6 md:p-8">
        <h1 className="type-headline-large md:type-display-small">{title}</h1>
        <p className="mt-3 max-w-3xl type-body-large text-on-surface-variant">{description}</p>
        <p className="mt-4 type-body-medium text-on-surface-variant">{api.provider} · {api.id}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Badge>{t(API_KIND_LABELS[api.kind])}</Badge>
          <Badge>{api.status === "implemented" ? t("MCP tools available") : t("MCP support planned")}</Badge>
        </div>
        <div className="mt-5 flex flex-wrap gap-2">
          {mcpService || providerRequest ? <ButtonLink href="#request-examples">{t("Request examples")}</ButtonLink> : null}
          <ButtonLink href={api.docs} variant="outlined" target="_blank" rel="noreferrer">{t("Publisher documentation")}</ButtonLink>
        </div>
      </header>

      {mcpService || providerRequest ? (
        <section id="request-examples" className="mt-8 scroll-mt-24" aria-labelledby="request-examples-title">
          <h2 id="request-examples-title" className="type-title-large">{t("Request examples")}</h2>
          <SnackbarProvider>
            <div className={mcpService && providerRequest ? "mt-4 grid items-start gap-4 lg:grid-cols-2" : "mt-4 max-w-3xl"}>
              {mcpService ? (
                <div className="min-w-0 rounded-xl border border-outline-variant p-4 md:p-5">
                  <h3 className="type-title-medium">{t("With MCPRouter")}</h3>
                  <p className="mt-2 type-body-medium text-on-surface-variant">
                    {t.rich("Set {variable} to an API key with access to this service.", { variable: <code className="break-all font-mono">MCPROUTER_API_KEY</code> })}
                  </p>
                  <div className="mt-3">
                    <CodeBlock code={mcpRequestExample(seoOrigin(), mcpService.id, mcpCall)} label={mcpCall ? "tools/call" : "tools/list"} what={t("Copied")} wrap />
                  </div>
                  <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2 type-label-large text-primary">
                    <Link className="hover:underline" href="/keys">{t("Get an API key")}</Link>
                    <Link className="hover:underline" href="/guides">{t("Setup guides")}</Link>
                  </div>
                </div>
              ) : null}
              {providerRequest ? (
                <div className="min-w-0 rounded-xl border border-outline-variant p-4 md:p-5">
                  <h3 className="type-title-medium">{publisherRequest ? t("Direct from the publisher") : t("Find the publisher's resources")}</h3>
                  <p className="mt-2 type-body-medium text-on-surface-variant">
                    {publisherRequest ? t("Send the request to {provider}.", { provider: api.provider }) :
                      t.rich("Query the DATA.GOV.HK catalogue. {field} contains the provider's endpoints or download links.", { field: <code className="break-all font-mono">result.resources</code> })}
                  </p>
                  <div className="mt-3">
                    <CodeBlock code={providerRequest} label="cURL" what={t("Copied")} wrap />
                  </div>
                </div>
              ) : null}
            </div>
          </SnackbarProvider>
        </section>
      ) : null}

      {services.length ? (
        <section className="mt-8" aria-labelledby="api-services-title">
          <h2 id="api-services-title" className="type-title-large">{t("MCP services")}</h2>
          <ul className="stagger mt-4 grid gap-3 md:grid-cols-2">{services.map((service) => (
            <li key={service.id}>
              <Link href={"/sources/" + service.id} className="state-layer block h-full rounded-lg bg-surface-container-low p-4">
                <span className="type-title-medium text-primary">{t(service.title)}</span>
                <p className="mt-2 type-body-medium text-on-surface-variant">{t(service.description)}</p>
              </Link>
            </li>
          ))}</ul>
        </section>
      ) : null}

      {api.datasets.length ? (
        <section className="mt-8" aria-labelledby="source-datasets-title">
          <h2 id="source-datasets-title" className="type-title-large">{t("Source datasets")}</h2>
          <ul className="mt-4 flex flex-col gap-3">
            {sources.map((source) => <DatasetItem key={source.id} dataset={source} showProvider />)}
            {api.datasets.filter((id) => !sources.some((source) => source.id === id)).map((id) => (
              <li key={id}><a className="break-all text-primary hover:underline" href={"https://data.gov.hk/en-data/dataset/" + encodeURIComponent(id)} target="_blank" rel="noreferrer">{id}</a></li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}
