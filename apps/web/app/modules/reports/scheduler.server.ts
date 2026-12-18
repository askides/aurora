import { and, eq, exists, gte, lt, or, sql } from "drizzle-orm";
import {
  emailReports,
  events,
  trafficAlerts,
  users,
  websiteMembers,
  websites,
  type AlertKind,
} from "~/db/schema";
import * as metrics from "~/modules/analytics/metrics.server";
import { getWebsiteBreakdown } from "~/modules/analytics/queries.server";
import { mailConfigured, sendMail, type Mail } from "~/modules/mail/mailer.server";
import { db } from "~/shared/lib/db.server";
import { renderAlert, renderReport } from "./content";
import {
  ALERT_RULES,
  alertFires,
  alertQuiet,
  periodLabel,
  periodStart,
  reportDue,
  reportWindow,
} from "./periods";

const TICK_MS = 5 * 60_000;

/** Only people who can still open the site get mail about it. */
const stillHasAccess = (userColumn: typeof emailReports.user_id | typeof trafficAlerts.user_id) => {
  return or(
    eq(websites.user_id, userColumn),
    exists(
      db
        .select({ one: sql`1` })
        .from(websiteMembers)
        .where(
          and(eq(websiteMembers.website_id, websites.id), eq(websiteMembers.user_id, userColumn)),
        ),
    ),
  );
};

const dashboardLink = (wid: string) => {
  const base = process.env.AURORA_PUBLIC_URL?.trim().replace(/\/+$/, "");

  return base ? `${base}/websites/${wid}/analytics` : undefined;
};

/**
 * Sends `mail` once for a row, however many processes tick at the same time:
 * the row is claimed by moving its `last_sent_at` from the value this process
 * read, and only one UPDATE can match that. A failed send puts it back, so the
 * next tick tries again.
 */
async function sendClaimed(
  table: typeof emailReports | typeof trafficAlerts,
  row: { id: string; last_sent_at: Date | null },
  now: Date,
  mail: Mail,
) {
  const [claimed] = await db
    .update(table)
    .set({ last_sent_at: now })
    .where(
      and(
        eq(table.id, row.id),
        row.last_sent_at === null
          ? sql`${table.last_sent_at} is null`
          : eq(table.last_sent_at, row.last_sent_at),
      ),
    )
    .returning({ id: table.id });

  if (!claimed) {
    return false;
  }

  try {
    await sendMail(mail);

    return true;
  } catch (error) {
    await db.update(table).set({ last_sent_at: row.last_sent_at }).where(eq(table.id, row.id));
    console.error(`[aurora] could not send mail to ${mail.to}:`, error);

    return false;
  }
}

export async function sendDueReports(now: Date) {
  const rows = await db
    .select({
      id: emailReports.id,
      frequency: emailReports.frequency,
      last_sent_at: emailReports.last_sent_at,
      website_id: websites.id,
      site: websites.name,
      email: users.email,
    })
    .from(emailReports)
    .innerJoin(websites, eq(websites.id, emailReports.website_id))
    .innerJoin(users, eq(users.id, emailReports.user_id))
    .where(
      and(
        // The earlier of the two boundaries, so the query never misses one;
        // reportDue below decides per row.
        lt(emailReports.last_sent_at, periodStart("weekly", now)),
        stillHasAccess(emailReports.user_id),
      ),
    );

  let sent = 0;

  for (const row of rows) {
    if (!reportDue(row.frequency, row.last_sent_at, now)) {
      continue;
    }

    const { start, end } = reportWindow(row.frequency, now);
    const length = end.getTime() - start.getTime();
    const window = { start: start.getTime(), end: end.getTime() };

    const [stats, previous, pages, sources] = await Promise.all([
      metrics.statistics(row.website_id, window),
      metrics.statistics(row.website_id, { start: window.start - length, end: window.start }),
      getWebsiteBreakdown(row.website_id, "pages", window),
      getWebsiteBreakdown(row.website_id, "referrers", window),
    ]);

    const mail = renderReport({
      site: row.site,
      frequency: row.frequency,
      period: periodLabel(row.frequency, start),
      stats,
      previous,
      pages: pages.rows,
      sources: sources.rows,
      link: dashboardLink(row.website_id),
    });

    if (await sendClaimed(emailReports, row, now, { to: row.email, ...mail })) {
      sent++;
    }
  }

  return sent;
}

export async function sendDueAlerts(now: Date) {
  const rows = await db
    .select({
      id: trafficAlerts.id,
      kind: trafficAlerts.kind,
      threshold: trafficAlerts.threshold,
      last_sent_at: trafficAlerts.last_sent_at,
      website_id: websites.id,
      site: websites.name,
      site_created_at: websites.created_at,
      email: users.email,
    })
    .from(trafficAlerts)
    .innerJoin(websites, eq(websites.id, trafficAlerts.website_id))
    .innerJoin(users, eq(users.id, trafficAlerts.user_id))
    .where(stillHasAccess(trafficAlerts.user_id));

  // Several people can watch one site: count each site and window once.
  const counted = new Map<string, Promise<number>>();

  const visitors = (wid: string, kind: AlertKind) => {
    const key = `${wid}:${kind}`;

    if (!counted.has(key)) {
      counted.set(
        key,
        db
          .select({ n: sql<number>`count(distinct ${events.visitor_id})::int` })
          .from(events)
          .where(
            and(
              eq(events.website_id, wid),
              eq(events.type, "pageview"),
              gte(events.created_at, new Date(now.getTime() - ALERT_RULES[kind].window)),
              lt(events.created_at, now),
            ),
          )
          .then(([row]) => {
            return Number(row?.n ?? 0);
          }),
      );
    }

    return counted.get(key)!;
  };

  let sent = 0;

  for (const row of rows) {
    // A site younger than the drop window has not had a day to fill yet.
    const tooYoung =
      row.kind === "drop" &&
      now.getTime() - row.site_created_at.getTime() < ALERT_RULES.drop.window;

    if (tooYoung || alertQuiet(row.kind, row.last_sent_at, now)) {
      continue;
    }

    const count = await visitors(row.website_id, row.kind);

    if (!alertFires(row.kind, count, row.threshold)) {
      continue;
    }

    const mail = renderAlert({
      site: row.site,
      kind: row.kind,
      visitors: count,
      threshold: row.threshold,
      link: dashboardLink(row.website_id),
    });

    if (await sendClaimed(trafficAlerts, row, now, { to: row.email, ...mail })) {
      sent++;
    }
  }

  return sent;
}

export async function tick(now = new Date()) {
  if (!mailConfigured()) {
    return;
  }

  try {
    await sendDueReports(now);
    await sendDueAlerts(now);
  } catch (error) {
    console.error("[aurora] mail tick failed:", error);
  }
}

const started = Symbol.for("aurora.mailScheduler");

/**
 * Checks for due reports and alerts every five minutes in this process.
 * Idempotent, so a dev server reloading the module does not stack timers, and
 * unref'd, so it never keeps the process alive on its own.
 */
export function startScheduler() {
  const registry = globalThis as typeof globalThis & { [started]?: true };

  if (registry[started] || process.env.VITEST || !mailConfigured()) {
    return;
  }

  registry[started] = true;
  setTimeout(() => {
    void tick();
  }, 30_000).unref();
  setInterval(() => {
    void tick();
  }, TICK_MS).unref();
}
