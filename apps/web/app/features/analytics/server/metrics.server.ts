import localeCodes from "locale-codes";
import type { ChartMetric } from "~/features/analytics/shared/chart";
import type { DimensionFilter } from "~/features/analytics/shared/filters";
import type {
  Breakdown,
  BreakdownRow,
  Breakdowns,
  BreakdownUnit,
  FunnelReport,
  PropertyBreakdown,
  Statistics,
  TimeseriesPoint,
} from "~/features/analytics/shared/types";
import { getFunnels } from "~/features/funnels/server/queries.server";
import {
  BREAKDOWN_DIMENSIONS,
  BREAKDOWN_SCOPES,
  type BreakdownDimension,
  getWebsiteBreakdown,
  getWebsiteCustomEvents,
  getFunnelCounts,
  getWebsiteEventProperties,
  getWebsiteExitPages,
  getWebsiteStatistics,
  getWebsiteViewsTimeSeries,
  type CustomEventRow,
  type EventRevenue,
} from "./queries.server";
import type { RolledDays } from "./rollup-window.server";
import { getRolledUntil, rollUpInBackground } from "./rollups.server";

export type {
  Breakdown,
  BreakdownRow,
  Breakdowns,
  BreakdownUnit,
  CustomEventRow,
  PropertyBreakdown,
  EventRevenue,
  Statistics,
  TimeseriesPoint,
};

/**
 * The window every panel is asked for, as epoch milliseconds, and the whole
 * days of it the daily totals answer (see rollup-window.ts).
 */
type Window = {
  start: number;
  end: number;
  dimensions?: DimensionFilter[];
  rolled?: RolledDays | null;
};

/**
 * How far the site's daily totals reach, as a UTC midnight, or null if they
 * were never built. Also starts building the days that are missing, in the
 * background, so the render that finds them missing reads raw events and a
 * later one reads the totals.
 */
export async function rolledUntil(wid: string): Promise<number | null> {
  rollUpInBackground(wid);

  return getRolledUntil(wid);
}

/**
 * The chart's series, one point per bucket, gaps included.
 *
 * The padding used to be generated here, by stepping milliseconds from a zone
 * offset this module derived itself. That is a second implementation of the
 * calendar Postgres already has, and it disagreed with the first one for 37
 * IANA zones, for every window containing a DST transition, and for numeric
 * zones — each disagreement showing up as buckets the chart quietly read as
 * zero, under stat tiles that still counted the same events. The series now
 * arrives padded from the same statement that counts, so there is nothing left
 * for the two sides to disagree about; see getWebsiteViewsTimeSeries.
 */
export async function timeseries(
  wid: string,
  filters: Window & { unit: string; tz: string; metric?: ChartMetric },
): Promise<TimeseriesPoint[]> {
  const rows = await getWebsiteViewsTimeSeries(wid, filters);

  return rows.map((row) => {
    return {
      timeseries: row.ts.toISOString(),
      count: row.count,
    };
  });
}

/**
 * Every panel, in parallel.
 *
 * One query per dimension: they are independent index ranges over the same
 * window, so the database reads each one on its own and nothing here waits on
 * anything else. What used to be a `metadata.type` string threaded through two
 * joins is now the choice of a column, which is why a panel costs a query and
 * no more.
 *
 * Each panel arrives carrying the unit it is counted in — the acquisition
 * dimensions are per-session and the rest per-pageview (see BREAKDOWN_SCOPES) —
 * and that travels through untouched, so nothing between the query and the
 * column header gets to decide what the numbers are.
 */
/** A panel nobody asked for: its unit, and no rows. */
function unread(dimension: BreakdownDimension): Breakdown {
  return { unit: BREAKDOWN_SCOPES[dimension].unit, rows: [] };
}

/**
 * Every panel, or only the ones named: a caller that shows one panel should not
 * pay for the other fourteen. The rest come back empty.
 */
export async function breakdowns(
  wid: string,
  filters: Window,
  only?: readonly (keyof Breakdowns)[],
): Promise<Breakdowns> {
  const wanted = (dimension: keyof Breakdowns) => {
    return !only || only.includes(dimension);
  };

  const [panels, exitPages] = await Promise.all([
    Promise.all(
      BREAKDOWN_DIMENSIONS.map(async (dimension) => {
        const panel = wanted(dimension)
          ? await getWebsiteBreakdown(wid, dimension, filters)
          : unread(dimension);

        return [
          dimension,
          dimension === "locales" ? { ...panel, rows: panel.rows.map(toLocaleName) } : panel,
        ] as const;
      }),
    ),
    wanted("exitPages")
      ? getWebsiteExitPages(wid, filters)
      : ({ unit: "sessions", rows: [] } satisfies Breakdown<"sessions">),
  ]);

  return { ...Object.fromEntries(panels), exitPages } as Breakdowns;
}

/**
 * `en-GB` is the only dimension the database stores in a form nobody reads.
 *
 * Resolved to the language, qualified by region when the tag carries one.
 * Not to locale-codes' `location` alone, which is what this returned while the
 * panel was still mislabelled as countries: a locales list reading "Italy" next
 * to a countries list reading "Italy" is the same answer twice, and it drops
 * the half of the tag the panel exists for. The browser language says who the
 * reader is, the edge header says where they are, and they disagree often.
 * `location` is also null on a bare `en` or `fr`, so that reading left the
 * panel mixing country names with raw tags.
 */
function toLocaleName(row: BreakdownRow): BreakdownRow {
  const locale = localeCodes.getByTag(row.element);

  // Unknown to locale-codes, including the empty bucket the panels label
  // "Unknown": the tag survives rather than becoming "undefined".
  if (!locale?.name) {
    return row;
  }

  return {
    ...row,
    // The tag the row stands for, which is what a filter on it has to match:
    // the display name is not stored anywhere.
    values: row.values ?? [row.element],
    element: locale.location ? `${locale.name} (${locale.location})` : locale.name,
  };
}

export function statistics(wid: string, filters: Window): Promise<Statistics> {
  return getWebsiteStatistics(wid, filters);
}

export function customEvents(wid: string, filters: Window): Promise<CustomEventRow[]> {
  return getWebsiteCustomEvents(wid, filters);
}

function eventsCarrying(panel: PropertyBreakdown) {
  return panel.rows.reduce((sum, row) => {
    return sum + row.count;
  }, 0);
}

/**
 * The custom-event properties as one panel per key, keys ordered by how many
 * events carried them, values by count. The query has already cut both.
 */
export async function eventProperties(wid: string, filters: Window): Promise<PropertyBreakdown[]> {
  const rows = await getWebsiteEventProperties(wid, filters);
  const byKey = new Map<string, PropertyBreakdown>();

  for (const row of rows) {
    const panel = byKey.get(row.key) ?? { key: row.key, unit: "events", rows: [] };

    panel.rows.push({ element: row.value, count: row.count, unique: row.unique });
    byKey.set(row.key, panel);
  }

  // oxlint-disable-next-line unicorn/no-array-sort
  return [...byKey.values()].sort((a, b) => {
    return eventsCarrying(b) - eventsCarrying(a) || a.key.localeCompare(b.key);
  });
}

/**
 * The previous window's counts laid over this one's buckets, by position.
 *
 * Both windows are the same length (see previousWindow in loader.server.ts),
 * so they pad to the same number of buckets except across a DST change, where
 * the hourly series can differ by one: the overlay then simply stops a bucket
 * early or late rather than shifting every point.
 */
export function withPrevious(current: TimeseriesPoint[], previous: TimeseriesPoint[]) {
  return current.map((point, index) => {
    return { ...point, previous: previous[index]?.count ?? 0 };
  });
}

/** Every funnel the site has defined, each counted over the window. */
export async function funnels(wid: string, filters: Window): Promise<FunnelReport[]> {
  const defined = await getFunnels(wid);

  return Promise.all(
    defined.map(async (funnel) => {
      return {
        id: funnel.id,
        name: funnel.name,
        steps: funnel.steps,
        counts: await getFunnelCounts(wid, funnel.steps, filters),
      };
    }),
  );
}
