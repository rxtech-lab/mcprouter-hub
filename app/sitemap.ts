import type { MetadataRoute } from "next";
import { isNull } from "drizzle-orm";
import { db } from "@/db";
import { datasets } from "@/db/schema";
import manifest from "@/generated/manifest.json";
import { apiDetailPath, apiTracker, HONG_KONG_APIS_PATH, isIndexableApi } from "@/lib/apis";
import { LOCALES } from "@/lib/i18n/config";
import { localizedHref } from "@/lib/i18n/routing";
import { MCP_CLIENTS } from "@/lib/mcp-clients";
import { seoOrigin } from "@/lib/seo";

// Workers Builds has no production database credentials. Read the live catalogue at request time.
export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const sources = await db.select({ id: datasets.id, organization: datasets.organization }).from(datasets)
    .where(isNull(datasets.removedAt)).orderBy(datasets.id);
  const activeDatasetIds = new Set(sources.map(({ id }) => id));
  const providers = new Set(sources.flatMap(({ organization }) => organization ? [organization] : []));
  const paths = ["/", "/sources", "/sources/apis", HONG_KONG_APIS_PATH, "/sources/providers", "/guides",
    ...manifest.services.map((service) => `/sources/${service.id}`),
    ...apiTracker.apis.filter((api) => isIndexableApi(api, activeDatasetIds)).map((api) => apiDetailPath(api.id)),
    ...Array.from(providers, (provider) => `/sources/providers/${encodeURIComponent(provider)}`),
    ...MCP_CLIENTS.map((client) => `/guides/${client.id}`),
  ];
  // Page metadata carries hreflang. Listing just the localized URLs keeps
  // the full catalogue sitemap within the deployment response size limit.
  const origin = seoOrigin();
  return paths.flatMap((path) => LOCALES.map((locale) => ({ url: origin + localizedHref(path, locale) })));
}
