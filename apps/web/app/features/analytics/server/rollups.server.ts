import { eq, sql } from "drizzle-orm";
import { reportsDb } from "~/platform/db/client.server";
import { events, rollupProgress } from "~/platform/db/schema";
import { BREAKDOWN_SCOPES, type BreakdownDimension } from "./queries.server";
import {
  DAY_MS,
  EXIT_PAGES_DIMENSION,
  GOALS_DIMENSION,
  isoDay,
  settledUntil,
} from "./rollup-window.server";

/**
 * Daily totals: the write side. The tables and why their figures add up across
 * days are described in schema.ts; the read side is in queries.server.ts.
 */

/** How far a site is rolled up, as a UTC midnight, or null if it never was. */
export async function getRolledUntil(wid: string): Promise<number | null> {
  const [row] = await reportsDb
    .select({ until: rollupProgress.rolled_until })
    .from(rollupProgress)
    .where(eq(rollupProgress.website_id, wid))
    .limit(1);

  return row ? Date.parse(`${row.until}T00:00:00Z`) : null;
}

/** A column of the `day_rows` CTE below, which keeps the events' own names. */
const col = (name: string) => {
  return sql.identifier(name);
};

/**
 * Every panel of one day, grouped exactly as getWebsiteBreakdown groups them:
 * coalesced to '', in pageviews or in opening pageviews by the panel's unit.
 * Empty values are kept even for the panels that omit them, which the read
 * side does, so the rule lives in one place.
 */
function breakdownSelects(wid: string, day: string) {
  const panels = (Object.keys(BREAKDOWN_SCOPES) as BreakdownDimension[]).map((dimension) => {
    const { column, unit } = BREAKDOWN_SCOPES[dimension];

    return sql`
      select ${wid}, ${dimension}, ${day}::date, coalesce(${col(column.name)}, ''),
        count(*)::int, count(distinct visitor_id)::int
      from day_rows
      where type = 'pageview' ${unit === "sessions" ? sql`and is_new_session` : sql``}
      group by 4`;
  });

  const goals = sql`
    select ${wid}, ${GOALS_DIMENSION}, ${day}::date, coalesce(name, ''),
      count(*)::int, count(distinct visitor_id)::int
    from day_rows
    where type = 'event'
    group by 4`;

  // Each session's last page; a session never crosses midnight, so the day
  // holds all of it.
  const exits = sql`
    select ${wid}, ${EXIT_PAGES_DIMENSION}, ${day}::date, element,
      count(*)::int, count(distinct visitor)::int
    from (
      select distinct on (session_id) coalesce(path, '') as element, visitor_id as visitor
      from day_rows
      where type = 'pageview'
      order by session_id, created_at desc, id desc
    ) as exits
    group by 4`;

  return sql.join([...panels, goals, exits], sql` union all `);
}

/**
 * Rolls up one UTC day of one site, in the caller's transaction. Idempotent:
 * the day's rows are replaced, not added to.
 */
async function rollUpDay(
  tx: Parameters<Parameters<typeof reportsDb.transaction>[0]>[0],
  wid: string,
  dayMs: number,
) {
  const day = isoDay(dayMs);
  const start = new Date(dayMs);
  const end = new Date(dayMs + DAY_MS);

  for (const table of ["daily_totals", "daily_breakdowns", "daily_revenue"]) {
    await tx.execute(
      sql`delete from ${sql.identifier(table)} where website_id = ${wid} and day = ${day}::date`,
    );
  }

  await tx.execute(
    sql`delete from quarter_views where website_id = ${wid} and at >= ${start} and at < ${end}`,
  );

  // One read of the day's events, shared by every insert. The range is the
  // same (website_id, type, created_at) index walk the dashboard makes.
  await tx.execute(sql`
    with day_rows as materialized (
      select * from ${events}
      where ${events.website_id} = ${wid}
        and ${events.type} in ('pageview', 'event')
        and ${events.created_at} >= ${start}
        and ${events.created_at} < ${end}
    ),
    totals as (
      insert into daily_totals
        (website_id, day, pageviews, visitors, sessions, bounces, duration_sum, timed_sessions,
          scroll_sum, scrolled_views)
      select ${wid}, ${day}::date, count(*)::int, count(distinct visitor_id)::int,
        count(distinct session_id)::int,
        count(distinct session_id) filter (where is_a_bounce)::int,
        sum(duration),
        count(distinct session_id) filter (where duration is not null)::int,
        sum(scroll_depth),
        count(scroll_depth)::int
      from day_rows
      where type = 'pageview'
      having count(*) > 0
    ),
    panels as (
      insert into daily_breakdowns (website_id, dimension, day, value, count, visitors)
      ${breakdownSelects(wid, day)}
    ),
    revenue as (
      insert into daily_revenue (website_id, day, name, currency, total)
      select ${wid}, ${day}::date, coalesce(name, ''), currency, sum(revenue)
      from day_rows
      where type = 'event' and revenue is not null and currency is not null
      group by 3, 4
    )
    insert into quarter_views (website_id, at, views)
    select ${wid}, date_bin('15 minutes', created_at, timestamptz '2000-01-01 00:00:00+00'), count(*)::int
    from day_rows
    where type = 'pageview'
    group by 2
  `);

  await tx
    .insert(rollupProgress)
    .values({ website_id: wid, rolled_until: isoDay(dayMs + DAY_MS) })
    .onConflictDoUpdate({
      target: rollupProgress.website_id,
      set: { rolled_until: isoDay(dayMs + DAY_MS) },
    });
}

/**
 * Rolls up the site's finished days that are not rolled up yet, oldest first,
 * one transaction per day, until it is current or `budgetMs` has passed.
 * Returns the days it rolled up.
 *
 * Safe to run from several processes at once: each day takes a per-site
 * advisory lock and gives up if another process holds it, and each re-reads
 * the progress row under that lock.
 */
export async function rollUp(wid: string, { budgetMs = 20_000, now = Date.now() } = {}) {
  const deadline = performance.now() + budgetMs;
  const limit = settledUntil(now);
  let rolled = 0;

  while (performance.now() < deadline) {
    const more = await reportsDb.transaction(async (tx) => {
      const { rows: locked } = await tx.execute<{ locked: boolean }>(
        sql`select pg_try_advisory_xact_lock(hashtextextended(${`rollup:${wid}`}, 0)) as locked`,
      );

      if (!locked[0]?.locked) {
        return false;
      }

      const { rows } = await tx.execute<{ next: string | null }>(sql`
        select coalesce(
          (select rolled_until::text from rollup_progress where website_id = ${wid}),
          -- Per type, so each is one step down the (website_id, type,
          -- created_at) index rather than a scan of the site's whole range.
          (select least(
            (select min(created_at) from ${events} where website_id = ${wid} and type = 'pageview'),
            (select min(created_at) from ${events} where website_id = ${wid} and type = 'event')
          )::date::text)
        ) as next
      `);

      const next = rows[0]?.next;

      // A site with no events yet has nothing to roll up, and its progress
      // starts at its first event whenever that arrives.
      if (!next) {
        return false;
      }

      const dayMs = Date.parse(`${next}T00:00:00Z`);

      if (dayMs >= limit) {
        return false;
      }

      await rollUpDay(tx, wid, dayMs);

      return true;
    });

    if (!more) {
      break;
    }

    rolled++;
  }

  return rolled;
}

const running = new Set<string>();

/**
 * Starts rolling a site up without waiting for it. The dashboard calls this on
 * every render, so the first render after a day ends, or after upgrading,
 * starts the work and the next ones read the result. Never more than one run
 * per site per process.
 */
export function rollUpInBackground(wid: string) {
  if (running.has(wid)) {
    return;
  }

  running.add(wid);

  rollUp(wid)
    .catch((error: unknown) => {
      console.error(`[rollup] ${wid}`, error);
    })
    .finally(() => {
      running.delete(wid);
    });
}
