import { ArrowRight } from "lucide-react";
import { ButtonLink } from "@/components/m3/button";
import { SeoBreadcrumbs } from "@/components/seo-breadcrumbs";
import { hongKongApiReferences } from "@/lib/api-reference";
import { apiDetailPath, HONG_KONG_APIS_PATH } from "@/lib/apis";
import { localizedHref } from "@/lib/i18n/routing";
import { getT } from "@/lib/i18n/server";
import { msg } from "@/lib/i18n/translate";
import { seoMetadata } from "@/lib/seo";

const title = msg("Hong Kong Open Data APIs");
const description = msg("Copy cURL and MCP examples for Hong Kong open data, including MTR next trains, KMB and Citybus arrivals, Observatory weather and airport flights.");

const groups = [
  { id: "transport", label: msg("Transport"), apis: ["API-0014", "API-0015", "API-0003", "API-0004", "API-0023"] },
  { id: "weather", label: msg("Weather and air quality"), apis: ["API-0007", "API-0009", "API-0031"] },
  { id: "reference", label: msg("Addresses and finance"), apis: ["API-0049", "API-0047"] },
];

export async function generateMetadata() {
  const t = await getT();
  return seoMetadata(t(title), t(description), HONG_KONG_APIS_PATH);
}

export default async function HongKongApisPage() {
  const t = await getT();

  return (
    <>
      <SeoBreadcrumbs items={[{ name: "MCPRouter", href: "/" }, { name: t("APIs"), href: "/sources/apis" }, { name: t(title), href: HONG_KONG_APIS_PATH }]} />
      <header className="rounded-xl bg-surface-container-low p-6 md:p-8">
        <h1 className="type-headline-large md:type-display-small">{t(title)}</h1>
        <p className="mt-3 max-w-2xl type-body-large text-on-surface-variant">{t(description)}</p>
        <ButtonLink href="/sources/apis" variant="outlined" className="mt-5">{t("Browse the full API directory")}</ButtonLink>
      </header>

      {groups.map(({ id, label, apis }) => (
        <section key={id} aria-labelledby={id} className="mt-8">
          <h2 id={id} className="type-title-large">{t(label)}</h2>
          <ul className="stagger mt-4 grid gap-3 md:grid-cols-2">
            {apis.map((apiId) => {
              const reference = hongKongApiReferences[apiId];
              if (!reference) return null;
              return (
                <li key={apiId}>
                  <a href={localizedHref(apiDetailPath(apiId), t.locale)} className="state-layer flex h-full items-start gap-3 rounded-lg border border-outline-variant p-4">
                    <span className="min-w-0 flex-1">
                      <span className="block type-title-medium text-primary">{t(reference.title)}</span>
                      <span className="mt-1 block type-body-medium text-on-surface-variant">{t(reference.description)}</span>
                    </span>
                    <ArrowRight size={20} aria-hidden className="mt-1 shrink-0 text-primary" />
                  </a>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </>
  );
}
