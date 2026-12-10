import "server-only";
import { serviceById } from "@/generated/registry";
import { hongKongApiReferences } from "@/lib/api-reference";
import type { ApiEntry } from "@/lib/apis";
import type { Locale } from "@/lib/i18n/config";
import { appResourceUri, hasApp, MCP_APP_MIME_TYPE } from "@/lib/mcp/apps";
import type { ServiceDefinition, ToolDefinition } from "@/lib/mcp/types";
import type { ParamSpec } from "@/mcp/schema";

// Shared services cover several publisher APIs. These are the operations for each one.
const operationsByApi: Partial<Record<string, readonly string[]>> = {
  "API-0003": ["kmb_route_eta", "kmb_stop_eta", "kmb_routes", "kmb_stops", "kmb_stop", "kmb_route_stops"],
  "API-0004": ["citybus_eta", "citybus_routes", "citybus_stop", "citybus_route_stops"],
  "API-0005": ["gmb_stop_eta", "gmb_route_stop_eta", "gmb_routes", "gmb_route", "gmb_route_stops", "gmb_stop", "gmb_stop_routes"],
  "API-0007": ["hko_current_weather"],
  "API-0008": ["hko_local_forecast"],
  "API-0009": ["hko_nine_day_forecast"],
  "API-0010": ["hko_warning_summary", "hko_warning_details"],
  "API-0011": ["hko_special_weather_tips"],
  "API-0012": ["hko_earthquake"],
  "API-0013": ["hko_lunar_date"],
  "API-0014": ["mtr_next_train"],
  "API-0015": ["mtr_light_rail_schedule"],
  "API-0016": ["mtr_bus_schedule"],
  "API-0018": ["nlb_eta", "nlb_routes", "nlb_route_stops"],
  "API-0019": ["tram_routes", "tram_stops"],
  "API-0020": ["ferry_arrivals", "ferry_routes"],
  "API-0021": ["ferry_arrivals", "ferry_routes", "hkkf_timetable", "hkkf_fares"],
  "API-0024": ["traffic_news"],
  "API-0025": ["traffic_journey_times"],
  "API-0026": ["traffic_cameras"],
  "API-0027": ["border_waiting_times"],
  "API-0028": ["parking_meter_vacancy", "parking_meter_spaces", "parking_meter_nearby"],
  "API-0030": ["hko_rainfall_past_hour"],
  "API-0032": ["hko_tide_observations", "hko_tide_times"],
  "API-0034": ["hko_uv_index"],
  "API-0035": ["hko_lightning"],
  "API-0036": ["hko_sun_moon"],
  "API-0037": ["hko_regional_weather"],
  "API-0038": ["hko_heat_stress"],
  "API-0121": ["amigo_taxi_fleet"],
  "API-0153": ["big_boss_taxi_fleet"],
  "API-1424": ["border_passenger_throughput"],
  "API-1427": ["border_vehicle_throughput"],
  "API-1541": ["dpo_bus_stop_eta", "dpo_bus_stop_routes"],
  "API-2501": ["border_daily_passengers"],
  "API-2503": ["border_annual_traffic"],
  "API-3629": ["parking_sensor_vacancy"],
};

export type ToolEntry = { service: ServiceDefinition; tool: ToolDefinition; operation: ToolDefinition; fixed?: Record<string, string> };

export function serviceToolEntries(serviceId: string): ToolEntry[] {
  const service = serviceById.get(serviceId);
  return service?.tools.flatMap((tool) => (tool.operations ?? [tool]).map((operation) => ({ service, tool, operation }))) ?? [];
}

export function entryHasApp({ service, tool, operation }: ToolEntry) {
  return hasApp(service, tool) && hasApp(service, operation);
}

function matchingApiTools(api: ApiEntry, serviceId: string): ToolEntry[] {
  const service = serviceById.get(serviceId);
  if (!service) return [];
  const ferryOperator = api.id === "API-0020" ? "sunferry" : api.id === "API-0021" ? "hkkf" : undefined;
  const entries = serviceToolEntries(serviceId).map((entry) => ferryOperator && entry.operation.spec.input.operator
    ? { ...entry, fixed: { operator: ferryOperator } } : entry);
  const named = operationsByApi[api.id];
  if (named) return named.flatMap((name) => entries.filter(({ operation }) => operation.name === name));
  if (service.apis.length === 1) return entries;

  return entries.filter(({ operation }) => {
    const table = operation.spec.query?.id;
    if (typeof table === "string" && api.datasets.includes(`hk-censtatd-tablechart-${table.toLowerCase()}`)) return true;
    const sources = operation.description.matchAll(/https:\/\/data\.gov\.hk\/(?:en|tc|sc)-data\/dataset\/([\w-]+)/g);
    return Array.from(sources).some(([, dataset]) => api.datasets.includes(dataset));
  });
}

export function apiToolEntries(api: ApiEntry): ToolEntry[] {
  if (api.status !== "implemented") return [];
  return api.services.flatMap((id) => serviceById.get(id)?.app ? matchingApiTools(api, id).filter(entryHasApp) : []);
}

export type ApiToolField = Pick<ParamSpec, "type" | "description" | "enum" | "default" | "required" | "minimum" | "maximum"> & { name: string };

export type ToolOption = {
  id: string;
  toolName: string;
  title: string;
  description: string;
  app?: { resourceUri: string; mimeType: typeof MCP_APP_MIME_TYPE };
  fields: ApiToolField[];
};

export type ApiToolOption = ToolOption & Required<Pick<ToolOption, "app">>;

export function appToolOption(tool: ToolOption): tool is ApiToolOption {
  return Boolean(tool.app);
}

function toolOption(entry: ToolEntry, locale: Locale, references: Array<(typeof hongKongApiReferences)[string]>): ToolOption {
  const { service, tool, operation, fixed = {} } = entry;
  const language = { en: "en", "zh-HK": "tc", "zh-CN": "sc" }[locale];
  const sample = references.find((reference) => reference?.service === service.id && reference.call.name === tool.name
    && (!tool.operations || reference.call.arguments.action === operation.name))?.call.arguments;
  return {
    id: operation.name,
    toolName: tool.name,
    title: operation.title ?? operation.name,
    description: operation.description,
    ...(entryHasApp(entry) ? { app: { resourceUri: appResourceUri(service.id), mimeType: MCP_APP_MIME_TYPE } } : {}),
    fields: Object.entries(operation.spec.input).filter(([name]) => !Object.hasOwn(fixed, name))
      .map(([name, { type, description, enum: values, default: fallback, required, minimum, maximum }]) => ({
        name, type, description, enum: values, required, minimum, maximum,
        default: name === "lang" && values?.includes(language) ? language : sample?.[name] ?? fallback,
      })),
  };
}

export function serviceToolOptions(serviceId: string, locale: Locale): ToolOption[] {
  const references = serviceById.get(serviceId)?.apis.map((apiId) => hongKongApiReferences[apiId]) ?? [];
  return serviceToolEntries(serviceId).map((entry) => toolOption(entry, locale, references));
}

/** The request tester can also run tools that only return raw data. */
export function apiRequestToolEntries(api: ApiEntry, serviceId: string): ToolEntry[] {
  if (api.status !== "implemented" || !api.services.includes(serviceId)) return [];
  const entries = matchingApiTools(api, serviceId);
  return entries.length ? entries : serviceToolEntries(serviceId);
}

export function apiRequestToolOptions(api: ApiEntry, serviceId: string, locale: Locale): ToolOption[] {
  return apiRequestToolEntries(api, serviceId).map((entry) => toolOption(entry, locale, [hongKongApiReferences[api.id]]));
}

export function apiToolOptions(api: ApiEntry, locale: Locale): ApiToolOption[] {
  const reference = hongKongApiReferences[api.id];
  const options = apiToolEntries(api).map((entry) => toolOption(entry, locale, [reference])).filter(appToolOption);
  const preferred = reference?.call.arguments.action ?? reference?.call.name;
  const first = options.findIndex((option) => option.id === preferred);
  if (first > 0) options.unshift(...options.splice(first, 1));
  return options;
}
