import type { AlertKind, ReportFrequency } from "~/db/schema";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/**
 * The start of the period `now` falls in, in UTC: Monday 00:00 for a week,
 * the 1st at 00:00 for a month. Reports cover whole periods, and in UTC
 * because a report goes to several people who need not share a zone.
 */
export function periodStart(frequency: ReportFrequency, now: Date) {
  if (frequency === "monthly") {
    return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  }

  const midnight = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const sinceMonday = (now.getUTCDay() + 6) % 7;

  return new Date(midnight - sinceMonday * DAY);
}

/** The last whole period before `now`: what a report sent now covers. */
export function reportWindow(frequency: ReportFrequency, now: Date) {
  const end = periodStart(frequency, now);

  const start =
    frequency === "monthly"
      ? new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - 1, 1))
      : new Date(end.getTime() - 7 * DAY);

  return { start, end };
}

/** Due once per period: when the last one went out before this period began. */
export function reportDue(frequency: ReportFrequency, lastSentAt: Date, now: Date) {
  return lastSentAt < periodStart(frequency, now);
}

/**
 * What an alert watches, and how long it stays quiet after firing so one
 * busy afternoon is one mail. A spike counts the last hour; a drop counts the
 * last day, so a quiet night is not mistaken for an outage.
 */
export const ALERT_RULES: Record<AlertKind, { window: number; cooldown: number }> = {
  spike: { window: HOUR, cooldown: 12 * HOUR },
  drop: { window: DAY, cooldown: DAY },
};

export function alertFires(kind: AlertKind, visitors: number, threshold: number) {
  return kind === "spike" ? visitors >= threshold : visitors < threshold;
}

export function alertQuiet(kind: AlertKind, lastSentAt: Date | null, now: Date) {
  return lastSentAt !== null && now.getTime() - lastSentAt.getTime() < ALERT_RULES[kind].cooldown;
}

export function periodLabel(frequency: ReportFrequency, start: Date) {
  if (frequency === "monthly") {
    return new Intl.DateTimeFormat("en-US", {
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    }).format(start);
  }

  return `week of ${new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  }).format(start)}`;
}
