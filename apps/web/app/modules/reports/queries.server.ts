import { and, eq } from "drizzle-orm";
import { emailReports, trafficAlerts, type AlertKind, type ReportFrequency } from "~/db/schema";
import { db } from "~/shared/lib/db.server";

export type Subscriptions = {
  reports: Record<ReportFrequency, boolean>;
  alerts: Record<AlertKind, number | null>;
};

/** Per site id, what `uid` has asked to be mailed about it. */
export async function getSubscriptions(uid: string) {
  const [reports, alerts] = await Promise.all([
    db
      .select({ website_id: emailReports.website_id, frequency: emailReports.frequency })
      .from(emailReports)
      .where(eq(emailReports.user_id, uid)),
    db
      .select({
        website_id: trafficAlerts.website_id,
        kind: trafficAlerts.kind,
        threshold: trafficAlerts.threshold,
      })
      .from(trafficAlerts)
      .where(eq(trafficAlerts.user_id, uid)),
  ]);

  const bySite: Record<string, Subscriptions> = {};

  const entry = (wid: string) => {
    bySite[wid] ??= {
      reports: { weekly: false, monthly: false },
      alerts: { spike: null, drop: null },
    };

    return bySite[wid];
  };

  for (const row of reports) {
    entry(row.website_id).reports[row.frequency] = true;
  }

  for (const row of alerts) {
    entry(row.website_id).alerts[row.kind] = row.threshold;
  }

  return bySite;
}

/**
 * Subscribing stamps `last_sent_at` with now, so the first report covers the
 * next whole period instead of arriving at once with the one already past.
 */
export async function setReport(uid: string, wid: string, frequency: ReportFrequency, on: boolean) {
  if (on) {
    await db
      .insert(emailReports)
      .values({ website_id: wid, user_id: uid, frequency, last_sent_at: new Date() })
      .onConflictDoNothing();

    return;
  }

  await db
    .delete(emailReports)
    .where(
      and(
        eq(emailReports.website_id, wid),
        eq(emailReports.user_id, uid),
        eq(emailReports.frequency, frequency),
      ),
    );
}

/** A threshold sets the alert, and resets its quiet period; null removes it. */
export async function setAlert(
  uid: string,
  wid: string,
  kind: AlertKind,
  threshold: number | null,
) {
  if (threshold === null) {
    await db
      .delete(trafficAlerts)
      .where(
        and(
          eq(trafficAlerts.website_id, wid),
          eq(trafficAlerts.user_id, uid),
          eq(trafficAlerts.kind, kind),
        ),
      );

    return;
  }

  await db
    .insert(trafficAlerts)
    .values({ website_id: wid, user_id: uid, kind, threshold })
    .onConflictDoUpdate({
      target: [trafficAlerts.website_id, trafficAlerts.user_id, trafficAlerts.kind],
      set: { threshold, last_sent_at: null },
    });
}
