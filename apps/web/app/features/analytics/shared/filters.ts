/**
 * Dashboard filters: "only count what matches these values".
 *
 * Client-safe on purpose. The dashboard reads and writes them as query
 * parameters, and the loader parses the same parameters with the same function,
 * so a filter the chip bar shows is exactly the filter the queries applied.
 *
 * Each key is one query parameter, and repeating a parameter is an OR within
 * that dimension (`?country=IT&country=FR`). Different keys AND together. The
 * empty string is a real value: it is the bucket the panels label "Unknown" or
 * "No referrer", so clicking that row filters to it rather than to nothing.
 */

/**
 * Where a dimension is recorded, which decides how it is matched.
 *
 * `view` columns are written on every event, so a row matches on its own.
 *
 * `session` columns are acquisition: ingest only keeps them on the pageview that
 * opened a visit (see BREAKDOWN_SCOPES in queries.server.ts), so matching them
 * row by row would keep the entry pageview and drop the rest of the visit. They
 * are matched by session instead: a row is kept when the visit it belongs to
 * arrived that way.
 */
export type FilterScope = "view" | "session";

export const FILTER_KEYS = [
  "page",
  "entry_page",
  "channel",
  "referrer",
  "browser",
  "os",
  "device",
  "country",
  "locale",
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
] as const;

export type FilterKey = (typeof FILTER_KEYS)[number];

export const FILTER_SCOPES: Record<FilterKey, FilterScope> = {
  page: "view",
  // The landing page belongs to the visit, like its referrer: a filter on it
  // keeps every page of the visits that started there.
  entry_page: "session",
  channel: "session",
  referrer: "session",
  browser: "view",
  os: "view",
  device: "view",
  country: "view",
  locale: "view",
  utm_source: "session",
  utm_medium: "session",
  utm_campaign: "session",
  utm_term: "session",
  utm_content: "session",
};

/** What the chip bar calls each dimension. */
export const FILTER_LABELS: Record<FilterKey, string> = {
  page: "Page",
  entry_page: "Entry page",
  channel: "Channel",
  referrer: "Referrer",
  browser: "Browser",
  os: "OS",
  device: "Device",
  country: "Country",
  locale: "Language",
  utm_source: "UTM source",
  utm_medium: "UTM medium",
  utm_campaign: "UTM campaign",
  utm_term: "UTM term",
  utm_content: "UTM content",
};

/** One dimension and the values any of which it may hold. */
export type DimensionFilter = { key: FilterKey; values: string[] };

/**
 * Bounds on what a URL can ask for. The parameters reach SQL as bound values,
 * so these are not about injection: they stop a public dashboard link being
 * turned into a statement with ten thousand parameters.
 */
const MAX_VALUES = 20;
const MAX_LENGTH = 1024;

export function isFilterKey(key: string): key is FilterKey {
  return (FILTER_KEYS as readonly string[]).includes(key);
}

/** Every filter the URL carries, in `FILTER_KEYS` order, duplicates removed. */
export function parseFilters(params: URLSearchParams): DimensionFilter[] {
  const filters: DimensionFilter[] = [];

  for (const key of FILTER_KEYS) {
    const values = [...new Set(params.getAll(key))]
      .filter((value) => {
        return value.length <= MAX_LENGTH;
      })
      .slice(0, MAX_VALUES);

    if (values.length > 0) {
      filters.push({ key, values });
    }
  }

  return filters;
}

/** Adds `value` to the filters on `key`, leaving the rest of the URL alone. */
export function addFilter(params: URLSearchParams, key: FilterKey, value: string) {
  if (!params.getAll(key).includes(value)) {
    params.append(key, value);
  }

  return params;
}

/** Drops one value, or the whole dimension when `value` is left out. */
export function removeFilter(params: URLSearchParams, key: FilterKey, value?: string) {
  if (value === undefined) {
    params.delete(key);

    return params;
  }

  const rest = params.getAll(key).filter((v) => {
    return v !== value;
  });

  params.delete(key);

  for (const v of rest) {
    params.append(key, v);
  }

  return params;
}

export function clearFilters(params: URLSearchParams) {
  for (const key of FILTER_KEYS) {
    params.delete(key);
  }

  return params;
}
