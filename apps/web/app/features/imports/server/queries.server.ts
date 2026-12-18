import { and, asc, desc, eq, gte, lte, min, sql } from "drizzle-orm";
import { db } from "~/platform/db/client.server";
import {
  events,
  importedDays,
  importedRows,
  imports,
  type ImportSource,
} from "~/platform/db/schema";
import { dateSpan, type ImportData } from "./csv.server";

const CHUNK = 5000;

export function listImports(wid: string) {
  return db
    .select()
    .from(imports)
    .where(eq(imports.website_id, wid))
    .orderBy(asc(imports.created_at));
}

/** The UTC day of the site's first pageview: imports stop the day before. */
export async function firstTrackedDate(wid: string) {
  const [row] = await db
    .select({ at: min(events.created_at) })
    .from(events)
    .where(and(eq(events.website_id, wid), eq(events.type, "pageview")));

  return row?.at ? new Date(row.at).toISOString().slice(0, 10) : null;
}

/** Writes a whole import or nothing. Returns null when no day was left to keep. */
export async function saveImport(
  wid: string,
  source: ImportSource,
  label: string,
  data: ImportData,
) {
  const span = dateSpan(data);

  if (!span) {
    return null;
  }

  return db.transaction(async (tx) => {
    const [created] = await tx
      .insert(imports)
      .values({ website_id: wid, source, label, first_date: span.first, last_date: span.last })
      .returning();

    for (let i = 0; i < data.days.length; i += CHUNK) {
      await tx.insert(importedDays).values(
        data.days.slice(i, i + CHUNK).map((day) => {
          return { ...day, import_id: created.id, website_id: wid };
        }),
      );
    }

    for (let i = 0; i < data.rows.length; i += CHUNK) {
      await tx.insert(importedRows).values(
        data.rows.slice(i, i + CHUNK).map((row) => {
          return { ...row, import_id: created.id, website_id: wid };
        }),
      );
    }

    return created;
  });
}

export async function deleteImport(wid: string, id: string) {
  await db.delete(imports).where(and(eq(imports.website_id, wid), eq(imports.id, id)));
}

export type ImportedWindow = {
  totals: {
    visitors: number;
    pageviews: number;
    sessions: number;
    bounces: number;
    duration: number;
    timedSessions: number;
  };
  /** Per day, keyed `2026-03-01`. */
  daily: Map<string, { pageviews: number; visitors: number; sessions: number }>;
  pages: { element: string; count: number; unique: number }[];
  sources: { element: string; count: number; unique: number }[];
};

/**
 * Imported figures for the calendar days a window touches, in its zone. An
 * import is whole days, so a window that starts or ends partway through one
 * takes the whole day; imports end before tracking began, so that edge only
 * matters at the oldest end of the history.
 */
export async function importedFor(
  wid: string,
  window: { from: number; to: number; tz: string },
  limit = 100,
): Promise<ImportedWindow | null> {
  const day = (ms: number) => {
    return new Intl.DateTimeFormat("en-CA", { timeZone: window.tz }).format(ms);
  };

  const first = day(window.from);
  const last = day(window.to - 1);

  const inDays = and(
    eq(importedDays.website_id, wid),
    gte(importedDays.date, first),
    lte(importedDays.date, last),
  );

  const daily = await db
    .select({
      date: importedDays.date,
      visitors: sql<number>`sum(${importedDays.visitors})::int`,
      pageviews: sql<number>`sum(${importedDays.pageviews})::int`,
      sessions: sql<number>`sum(${importedDays.sessions})::int`,
      bounces: sql<number>`sum(${importedDays.bounces})::int`,
      duration: sql<number>`coalesce(sum(${importedDays.duration}), 0)::float8`,
      timed: sql<number>`coalesce(sum(${importedDays.sessions}) filter (where ${importedDays.duration} is not null), 0)::int`,
    })
    .from(importedDays)
    .where(inDays)
    .groupBy(importedDays.date);

  const rowsOf = (kind: "page" | "source") => {
    return db
      .select({
        element: importedRows.element,
        count: sql<number>`sum(${importedRows.count})::int`,
        unique: sql<number>`sum(${importedRows.visitors})::int`,
      })
      .from(importedRows)
      .where(
        and(
          eq(importedRows.website_id, wid),
          eq(importedRows.kind, kind),
          gte(importedRows.date, first),
          lte(importedRows.date, last),
        ),
      )
      .groupBy(importedRows.element)
      .orderBy(desc(sql`sum(${importedRows.count})`))
      .limit(limit);
  };

  const [pages, sources] = await Promise.all([rowsOf("page"), rowsOf("source")]);

  if (daily.length === 0 && pages.length === 0 && sources.length === 0) {
    return null;
  }

  const totals = {
    visitors: 0,
    pageviews: 0,
    sessions: 0,
    bounces: 0,
    duration: 0,
    timedSessions: 0,
  };

  for (const row of daily) {
    totals.visitors += row.visitors;
    totals.pageviews += row.pageviews;
    totals.sessions += row.sessions;
    totals.bounces += row.bounces;
    totals.duration += row.duration;
    totals.timedSessions += row.timed;
  }

  return {
    totals,
    daily: new Map(
      daily.map((row) => {
        return [
          row.date,
          { pageviews: row.pageviews, visitors: row.visitors, sessions: row.sessions },
        ];
      }),
    ),
    pages,
    sources,
  };
}
