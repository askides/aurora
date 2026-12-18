/**
 * The dashboard's time filter vocabulary, shared by the loader and the picker.
 *
 * Kept out of analytics.server for the reason given in types.ts: the picker
 * needs these names, and importing them shouldn't drag the loader into the
 * browser bundle.
 *
 * Every window ultimately reaches the loader as a `from`/`to` pair of epoch
 * milliseconds. A preset is only shorthand for one that rolls with the clock,
 * which is why it stays in the URL as a name instead of being expanded: a
 * shared "last 7 days" link should mean the last seven days to whoever opens
 * it, not the week the sender was looking at.
 */
/**
 * `days` is the length of the window, and it has to be the number the label
 * says. These read 6 and 29 — inherited from the pre-rewrite loader, where they
 * were chosen so the day-bucketed chart would draw exactly 7 and 30 bars. That
 * is an argument about the shape of a chart, and it was paid for with every
 * figure on the dashboard: "Last 7 days" measured 144 hours, and the trend
 * beneath it compared 144 hours against the 144 before them. The chart now pads
 * from the window it is given, so the bar count follows the window rather than
 * the window following the bar count.
 */
export const RANGES = {
  LAST_24_HOURS: { label: "Last 24 hours", short: "24h", days: 1 },
  LAST_7_DAYS: { label: "Last 7 days", short: "7d", days: 7 },
  LAST_30_DAYS: { label: "Last 30 days", short: "30d", days: 30 },
} as const;

export type RangeKey = keyof typeof RANGES;

/** What the loader reports when the window came from an explicit from/to. */
export const CUSTOM_RANGE = "CUSTOM";

export const DEFAULT_RANGE: RangeKey = "LAST_24_HOURS";

export function isRangeKey(value: string | null): value is RangeKey {
  return value !== null && value in RANGES;
}

/** A preset by name, or a window pinned to two instants. */
export type RangeSelection = { range: RangeKey } | { from: number; to: number };

const DAY_PARAM = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * A `?from=` or `?to=` written as a calendar day, `2026-03-01`, as the
 * local-field `Date` the zone helpers speak, or null when it is not a real day.
 */
export function dayOfParam(value: string | null): Date | null {
  const match = value === null ? null : DAY_PARAM.exec(value);

  if (!match) {
    return null;
  }

  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(year, month - 1, day);

  // `new Date` rolls the 31st of a 30 day month over instead of refusing it.
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day
    ? date
    : null;
}

const pad = (value: number) => {
  return String(value).padStart(2, "0");
};

/** A calendar day as the dashboard address writes it: `2026-03-01`. */
export function dayParam(day: Date) {
  return `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`;
}

/**
 * The range a `?range=` value names: a key (`LAST_30_DAYS`) or its short form
 * (`30d`), which is what the readme's API example and most people type.
 */
export function rangeKeyOf(value: string): RangeKey | null {
  if (isRangeKey(value)) {
    return value;
  }

  for (const key of Object.keys(RANGES) as RangeKey[]) {
    if (RANGES[key].short === value) {
      return key;
    }
  }

  return null;
}
