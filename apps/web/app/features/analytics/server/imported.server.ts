import type { ChartMetric } from "~/features/analytics/shared/chart";
import type { Breakdown, Statistics, TimeseriesPoint } from "~/features/analytics/shared/types";
import type { ImportedWindow } from "~/features/imports/server/queries.server";

/**
 * Adds imported history to figures counted from events. Visitors add up
 * across days, which is what Aurora's own visitor counts already are
 * (visitor-days; ids reset daily), so the two kinds of history mean the same.
 */
export function addStatistics(stats: Statistics, imported: ImportedWindow | null): Statistics {
  if (!imported) {
    return stats;
  }

  const { totals } = imported;
  const tracked = stats.avgDuration === null ? 0 : stats.sessions;
  const timed = tracked + totals.timedSessions;
  const duration = (stats.avgDuration ?? 0) * tracked + totals.duration;

  return {
    ...stats,
    visits: stats.visits + totals.pageviews,
    uniqueVisits: stats.uniqueVisits + totals.visitors,
    sessions: stats.sessions + totals.sessions,
    bounces: stats.bounces + totals.bounces,
    avgDuration: timed === 0 ? stats.avgDuration : duration / timed,
  };
}

const FIELD: Record<ChartMetric, "pageviews" | "visitors" | "sessions"> = {
  pageviews: "pageviews",
  visitors: "visitors",
  sessions: "sessions",
};

/** Day buckets are keyed by the local date at midnight, written as UTC. */
export function addSeries(
  series: TimeseriesPoint[],
  imported: ImportedWindow | null,
  metric: ChartMetric,
  unit: "hour" | "day",
): TimeseriesPoint[] {
  // An import has no hours, so an hourly chart shows tracked data only.
  if (!imported || unit !== "day") {
    return series;
  }

  return series.map((point) => {
    const day = imported.daily.get(point.timeseries.slice(0, 10));

    return day && point.timeseries.endsWith("T00:00:00.000Z")
      ? { ...point, count: point.count + day[FIELD[metric]] }
      : point;
  });
}

/** Merges imported rows into a panel by name, and re-sorts it. */
export function addRows<B extends Breakdown>(
  panel: B,
  rows: { element: string; count: number; unique: number }[],
): B {
  if (rows.length === 0) {
    return panel;
  }

  const merged = new Map(
    panel.rows.map((row) => {
      return [row.element, { ...row }];
    }),
  );

  for (const row of rows) {
    const existing = merged.get(row.element);

    if (existing) {
      existing.count += row.count;
      existing.unique += row.unique;
    } else {
      merged.set(row.element, { element: row.element, count: row.count, unique: row.unique });
    }
  }

  return {
    ...panel,
    // A fresh array, so sorting it in place mutates nothing anyone else holds.
    // oxlint-disable-next-line unicorn/no-array-sort
    rows: [...merged.values()].sort((a, b) => {
      return b.count - a.count;
    }),
  };
}
