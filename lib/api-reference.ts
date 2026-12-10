import type { ApiEntry } from "@/lib/apis";
import { packageMetadataUrl } from "@/lib/catalog/ckan";
import { msg } from "@/lib/i18n/translate";
import type { Locale } from "@/lib/i18n/config";

type McpCall = {
  name: string;
  arguments: Record<string, string | number | boolean>;
};

type ApiReference = {
  title: string;
  description: string;
  service: string;
  call: McpCall;
  upstream: PublisherRequest;
};

export type PublisherRequest = {
  url: string;
  headers?: Record<string, string>;
  todayInHongKong?: true;
};

function shellQuote(value: string) {
  return "'" + value.replaceAll("'", "'\\''") + "'";
}

export function curlGet({ url, headers, todayInHongKong }: PublisherRequest) {
  const lines = [todayInHongKong ? "curl -fsS -G" : "curl -fsS", "  " + shellQuote(url)];
  for (const [name, value] of Object.entries(headers ?? {})) lines.push("  -H " + shellQuote(name + ": " + value));
  if (todayInHongKong) lines.push('  --data-urlencode "date=$(TZ=Asia/Hong_Kong date +%F)"');
  return lines.join(" \\\n");
}

export function publisherRequestUrl(request: PublisherRequest) {
  const url = new URL(request.url);
  if (request.todayInHongKong) url.searchParams.set("date", new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Hong_Kong" }));
  return url;
}

export function mcpRequestExample(origin: string, service: string, call?: McpCall) {
  const url = new URL("/api/mcp/s/" + encodeURIComponent(service) + "/streamable", origin);
  const body = call
    ? { jsonrpc: "2.0", id: 1, method: "tools/call", params: call }
    : { jsonrpc: "2.0", id: 1, method: "tools/list" };
  return [
    "curl -fsS -N \\",
    "  " + shellQuote(url.href) + " \\",
    '  -H "Authorization: Bearer $MCPROUTER_API_KEY" \\',
    "  -H 'Content-Type: application/json' \\",
    "  -H 'Accept: application/json, text/event-stream' \\",
    "  -H 'MCP-Protocol-Version: 2025-06-18' \\",
    "  --data-binary " + shellQuote(JSON.stringify(body, null, 2)),
  ].join("\n");
}

/** C&SD publishes a common data endpoint for its numbered statistical tables. */
export function censusTableRequest(datasetId: string, locale: Locale) {
  const table = /^hk-censtatd-tablechart-(\d{3}-\d{5}[a-z]?)$/.exec(datasetId);
  if (!table) return;
  const lang = { en: "en", "zh-HK": "tc", "zh-CN": "sc" }[locale];
  const query = new URLSearchParams({ id: table[1].toUpperCase(), lang, full_series: "1" });
  return "https://www.censtatd.gov.hk/api/get.php?" + query;
}

export function publisherExample(api: ApiEntry, sources: ReadonlyArray<{ id: string; isApi: boolean }>, locale: Locale) {
  const upstream = hongKongApiReferences[api.id]?.upstream;
  if (upstream) return { request: upstream, fromPublisher: true };

  for (const source of sources) {
    const url = source.isApi && censusTableRequest(source.id, locale);
    if (url) return { request: { url }, fromPublisher: true };
  }

  const source = sources.find(({ id }) => id === api.datasets[0]) ?? sources[0];
  if (source) return { request: { url: packageMetadataUrl(source.id, locale === "zh-HK" ? "tc" : "en") }, fromPublisher: false };
}

export function apiDescription(api: ApiEntry) {
  return api.description.replace(/\[([^\]]+)\]\(https?:\/\/[^)]+\)/g, "$1").replace(/\s+/g, " ").trim();
}

export const hongKongApiReferences: Partial<Record<string, ApiReference>> = {
  "API-0014": {
    title: msg("MTR Next Train API"),
    description: msg("Get live MTR arrival times by line and station in Hong Kong. Try the Tuen Ma Line at Hung Hom to see upcoming trains and destination codes."),
    service: "mtr",
    call: { name: "mtr_next_train", arguments: { line: "TML", sta: "HUH", lang: "en" } },
    upstream: { url: "https://rt.data.gov.hk/v1/transport/mtr/getSchedule.php?line=TML&sta=HUH&lang=EN" },
  },
  "API-0015": {
    title: msg("Hong Kong Light Rail Next Train API"),
    description: msg("Get the next Light Rail departures by stop and platform, with the route, destination and minutes to arrival. Try Tuen Mun Ferry Pier, stop 100."),
    service: "mtr",
    call: { name: "mtr_light_rail_schedule", arguments: { stationId: "100" } },
    upstream: { url: "https://rt.data.gov.hk/v1/transport/mtr/lrt/getSchedule?station_id=100" },
  },
  "API-0003": {
    title: msg("KMB and Long Win Bus ETA API"),
    description: msg("Get real-time Hong Kong bus arrivals for KMB and Long Win. The example requests arrival times along KMB route 1A using the standard service type."),
    service: "hk-bus",
    call: { name: "bus", arguments: { action: "kmb_route_eta", route: "1A", serviceType: "1" } },
    upstream: { url: "https://data.etabus.gov.hk/v1/transport/kmb/route-eta/1A/1" },
  },
  "API-0004": {
    title: msg("Citybus ETA API"),
    description: msg("Find real-time Citybus arrivals by Hong Kong route and stop. The example requests arrival times for route 1 at stop 001027."),
    service: "hk-bus",
    call: { name: "bus", arguments: { action: "citybus_eta", stopId: "001027", route: "1" } },
    upstream: { url: "https://rt.data.gov.hk/v2/transport/citybus/eta/ctb/001027/1" },
  },
  "API-0007": {
    title: msg("Hong Kong Observatory Weather API"),
    description: msg("Read current Hong Kong Observatory (HKO) weather data, including station temperatures, district rainfall, humidity and the latest update time."),
    service: "hko-weather",
    call: { name: "hko_current_weather", arguments: { lang: "en" } },
    upstream: { url: "https://data.weather.gov.hk/weatherAPI/opendata/weather.php?dataType=rhrread&lang=en" },
  },
  "API-0009": {
    title: msg("Hong Kong 9-Day Weather Forecast API"),
    description: msg("Get the Hong Kong Observatory's nine-day forecast with daily temperature ranges, humidity, winds and the chance of significant rain."),
    service: "hko-weather",
    call: { name: "hko_nine_day_forecast", arguments: { lang: "en" } },
    upstream: { url: "https://data.weather.gov.hk/weatherAPI/opendata/weather.php?dataType=fnd&lang=en" },
  },
  "API-0023": {
    title: msg("Hong Kong Airport Flight Information API"),
    description: msg("Look up Hong Kong International Airport (HKG) arrivals and departures with flight status, gates and baggage belts. Try today's passenger arrivals."),
    service: "hk-airport",
    call: { name: "airport_arrivals", arguments: { lang: "en", cargo: false } },
    upstream: {
      url: "https://www.hongkongairport.com/flightinfo-rest/rest/flights/past?lang=en&cargo=false&arrival=true",
      todayInHongKong: true,
    },
  },
  "API-0031": {
    title: msg("Hong Kong Air Quality Health Index API"),
    description: msg("Get the latest Air Quality Health Index (AQHI) and health risk by Hong Kong monitoring station. The Environmental Protection Department publishes the original feed as XML."),
    service: "epd-aqhi",
    call: { name: "aqhi_current", arguments: { lang: "en" } },
    upstream: { url: "https://www.aqhi.gov.hk/epd/ddata/html/out/aqhi_ind_rss_Eng.xml" },
  },
  "API-0047": {
    title: msg("HKMA Daily HIBOR API"),
    description: msg("Fetch recent Hong Kong Interbank Offered Rate (HIBOR) fixings through the Hong Kong Monetary Authority's daily API or the corresponding MCP tool."),
    service: "hkma-finance",
    call: { name: "hkma_hibor", arguments: { limit: 5 } },
    upstream: { url: "https://api.hkma.gov.hk/public/market-data-and-statistics/monthly-statistical-bulletin/er-ir/hk-interbank-ir-daily?segment=hibor.fixing&pagesize=5&offset=0&sortby=end_of_day&sortorder=desc" },
  },
  "API-0049": {
    title: msg("Hong Kong Address Lookup API"),
    description: msg("Search Hong Kong addresses by building or street name and get matching addresses and coordinates where available. Try Central Government Offices."),
    service: "hk-address",
    call: { name: "hk_address_lookup", arguments: { q: "Central Government Offices", lang: "en" } },
    upstream: {
      url: "https://www.als.gov.hk/lookup?q=Central%20Government%20Offices",
      headers: { Accept: "application/json" },
    },
  },
};
