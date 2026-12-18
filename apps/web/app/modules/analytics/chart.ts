/**
 * What the dashboard's chart can plot, and whether it overlays the previous
 * window. Client-safe: the chart's controls write these as query parameters and
 * the loader reads them back with the same functions.
 */

export const CHART_METRICS = {
  pageviews: { label: "Pageviews", noun: "pageviews" },
  visitors: { label: "Daily visitors", noun: "daily visitors" },
  sessions: { label: "Sessions", noun: "sessions" },
} as const;

export type ChartMetric = keyof typeof CHART_METRICS;

export const DEFAULT_CHART_METRIC: ChartMetric = "pageviews";

export function isChartMetric(value: string | null): value is ChartMetric {
  return value !== null && Object.hasOwn(CHART_METRICS, value);
}

/** `?metric=`, falling back to pageviews for anything it does not name. */
export function chartMetricOf(params: URLSearchParams): ChartMetric {
  const value = params.get("metric");

  return isChartMetric(value) ? value : DEFAULT_CHART_METRIC;
}

/** `?compare=previous` overlays the window before this one. */
export function comparesPrevious(params: URLSearchParams) {
  return params.get("compare") === "previous";
}
