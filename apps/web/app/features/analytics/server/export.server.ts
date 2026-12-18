import { CHART_METRICS } from "~/features/analytics/shared/chart";
import { bucketsWithin } from "~/features/analytics/shared/timezone";
import type { DashboardPayload } from "./loader.server";

/**
 * The dashboard as one CSV: the headline figures, the chart and every panel,
 * computed under the same range, timezone and filters as the page it was
 * downloaded from.
 *
 * One file rather than one per panel, so it opens in any spreadsheet without an
 * archive tool; the `section` column is what a pivot table or a filter splits
 * it by. Every row has the same five columns.
 */
const HEADER = ["section", "item", "value", "unit", "daily_visitors"] as const;

/**
 * A cell as RFC 4180 wants it, and defused for spreadsheets.
 *
 * Paths, referrers, utm values and prop values all arrive from unauthenticated
 * clients, and a cell starting with `=`, `+`, `-`, `@`, tab or carriage return
 * is a formula to Excel and Sheets. Prefixing a quote makes it text.
 */
export function csvCell(value: string | number | null | undefined) {
  if (value === null || value === undefined) {
    return "";
  }

  let text = String(value);

  if (typeof value === "string" && /^[=+\-@\t\r]/.test(text)) {
    text = `'${text}`;
  }

  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

function line(cells: (string | number | null | undefined)[]) {
  return cells.map(csvCell).join(",");
}

const PANELS: [keyof DashboardPayload["breakdowns"], string][] = [
  ["pages", "pages"],
  ["entryPages", "entry_pages"],
  ["exitPages", "exit_pages"],
  ["channels", "channels"],
  ["referrers", "referrers"],
  ["devices", "devices"],
  ["browsers", "browsers"],
  ["os", "operating_systems"],
  ["countries", "countries"],
  ["locales", "languages"],
  ["utmSources", "utm_sources"],
  ["utmMediums", "utm_mediums"],
  ["utmCampaigns", "utm_campaigns"],
  ["utmTerms", "utm_terms"],
  ["utmContents", "utm_contents"],
];

export function dashboardCsv(data: DashboardPayload) {
  const rows: string[] = [line([...HEADER])];
  const { stats } = data;

  rows.push(
    line(["summary", "pageviews", stats.visits, "views", null]),
    line(["summary", "daily_visitors", stats.uniqueVisits, "visitors", null]),
    line(["summary", "sessions", stats.sessions, "sessions", null]),
    line(["summary", "bounces", stats.bounces, "sessions", null]),
    line(["summary", "avg_visit_ms", stats.avgDuration, "ms", null]),
  );

  const metric = CHART_METRICS[data.metric].noun.replaceAll(" ", "_");

  // The same trim the chart applies: the padding reaches one bucket past the
  // window's exclusive end, and that bucket is never part of the range.
  for (const point of bucketsWithin(data.series, data.to, data.tz)) {
    rows.push(line([`chart_${data.unit}`, point.timeseries, point.count, metric, null]));
  }

  for (const [key, section] of PANELS) {
    const panel = data.breakdowns[key];

    for (const row of panel.rows) {
      rows.push(line([section, row.element, row.count, panel.unit, row.unique]));
    }
  }

  for (const goal of data.events) {
    rows.push(line(["goals", goal.name, goal.count, "events", goal.unique]));

    for (const money of goal.revenue) {
      rows.push(
        line([
          "goal_revenue",
          `${goal.name} (${money.currency})`,
          money.total,
          money.currency,
          null,
        ]),
      );
    }
  }

  for (const property of data.properties) {
    for (const row of property.rows) {
      rows.push(line([`property:${property.key}`, row.element, row.count, "events", row.unique]));
    }
  }

  for (const funnel of data.funnels) {
    funnel.steps.forEach((step, index) => {
      const count = funnel.counts[index];

      rows.push(
        line([
          `funnel:${funnel.name}`,
          `${index + 1}. ${step.value}`,
          count?.sessions ?? 0,
          "sessions",
          count?.visitors ?? 0,
        ]),
      );
    });
  }

  return `${rows.join("\r\n")}\r\n`;
}

/** The dashboard as a CSV download named after the site and the last day shown. */
export function csvResponse(siteName: string, data: Parameters<typeof dashboardCsv>[0]) {
  const day = new Date(data.to).toISOString().slice(0, 10);

  const slug =
    siteName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "site";

  return new Response(dashboardCsv(data), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="aurora-${slug}-${day}.csv"`,
      // A filtered view of someone's traffic; never worth a shared cache.
      "Cache-Control": "private, no-store",
    },
  });
}
