/**
 * Which days of a dashboard window the daily totals answer, and which the raw
 * events still do. Pure, so the arithmetic is tested without a database; the
 * tables are in schema.ts, the writes in rollups.server.ts.
 */

export const DAY_MS = 86_400_000;

/**
 * How long after midnight UTC a day is treated as finished.
 *
 * Nothing new is ever written into a past day: ingest stamps `created_at` with
 * the time it runs, and midnight closes every session. What still moves is the
 * duration beacon, which a reader sends when they leave a page, so a page read
 * at 23:50 reports its duration after midnight. Two hours covers all but the
 * longest-open tabs; a beacon later than that is left out of the day's total.
 */
export const SETTLE_MS = 2 * 3_600_000;

/** The `dimension` value that holds custom events by name, beside the panels. */
export const GOALS_DIMENSION = "goals";

/** The `dimension` value that holds each session's last page. */
export const EXIT_PAGES_DIMENSION = "exitPages";

/** UTC midnight at or before `ms`. */
export function utcDay(ms: number) {
  return Math.floor(ms / DAY_MS) * DAY_MS;
}

/** A UTC midnight as the `date` the rollup tables are keyed by. */
export function isoDay(ms: number) {
  return new Date(ms).toISOString().slice(0, 10);
}

/** Every day before this one is finished and may be rolled up. */
export function settledUntil(now: number) {
  return utcDay(now - SETTLE_MS);
}

/** The whole UTC days of a window that its queries read from the daily totals. */
export type RolledDays = { from: number; to: number };

/**
 * Which part of `[start, end)` the daily totals can answer.
 *
 * The whole UTC days inside the window that are already rolled up, or null
 * when there is not one. Everything else — the partial day at each end, and
 * the days not rolled up yet — the queries read from raw events, which is
 * exact rather than an estimate, so the split only changes the cost.
 */
export function rolledDays(start: number, end: number, rolledUntil: number | null) {
  if (rolledUntil === null) {
    return null;
  }

  const from = Math.ceil(start / DAY_MS) * DAY_MS;
  const to = Math.min(utcDay(end), rolledUntil);

  return to - from >= DAY_MS ? { from, to } : null;
}

/** The parts of `[start, end)` outside the rolled days, in order. */
export function rawRanges(start: number, end: number, rolled: RolledDays | null) {
  if (!rolled) {
    return [{ start, end }];
  }

  return [
    { start, end: rolled.from },
    { start: rolled.to, end },
  ].filter((range) => {
    return range.start < range.end;
  });
}
