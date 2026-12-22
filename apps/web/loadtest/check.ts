/**
 * Checks that the rows ingest wrote still mean what the dashboard assumes they
 * mean. Run it after `pnpm loadtest:http`: concurrency is what breaks
 * sessionization, and a load test that only counts status codes would report a
 * corrupted table as a pass.
 *
 *   pnpm loadtest:check                  # rows from the last hour
 *   pnpm loadtest:check --minutes 1440
 *
 * Exits non-zero when any invariant fails.
 */
import { parseArgs } from "node:util";
import { Pool } from "pg";

const { values: args } = parseArgs({
  options: {
    minutes: { type: "string", default: "60" },
  },
});

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error("DATABASE_URL is not set");
}

const pool = new Pool({ connectionString });

/**
 * Each query counts violations among sessions that started inside the window
 * (a session straddling its start would look like one missing its opening row).
 */
const CHECKS: [string, string][] = [
  [
    "every session has exactly one opening pageview",
    `select count(*) from (
       select 1 from events
       where type = 'pageview' and session_id in (select session_id from recent)
       group by website_id, session_id
       having count(*) filter (where is_new_session) <> 1
     ) as bad`,
  ],
  [
    "only one-page sessions are bounces",
    `select count(*) from (
       select 1 from events
       where type = 'pageview' and session_id in (select session_id from recent)
       group by website_id, session_id
       having count(*) filter (where is_a_bounce) > 0 and count(*) > 1
     ) as bad`,
  ],
  [
    "a bounce is always the opening pageview",
    `select count(*) from events
     where created_at >= $1 and is_a_bounce and not is_new_session`,
  ],
  [
    "a visitor is new at most once a day",
    `select count(*) from (
       select 1 from events
       where created_at >= $1 and is_new_visitor
       group by website_id, visitor_id
       having count(*) > 1
     ) as bad`,
  ],
  [
    "no pageview is more than 30 minutes after the one before it in its session",
    `select count(*) from (
       select created_at - lag(created_at) over (partition by website_id, session_id order by created_at) as gap
       from events
       where type = 'pageview' and session_id in (select session_id from recent)
     ) as gaps
     where gap >= interval '30 minutes'`,
  ],
  [
    "custom events carry no visit flag, token or duration",
    `select count(*) from events
     where created_at >= $1 and type = 'event'
       and (is_new_visitor or is_new_session or is_a_bounce or view_token is not null or duration is not null)`,
  ],
  [
    "view tokens are unique per site",
    `select count(*) from (
       select 1 from events
       where created_at >= $1 and view_token is not null
       group by website_id, view_token
       having count(*) > 1
     ) as bad`,
  ],
];

async function main() {
  const since = new Date(Date.now() - Number(args.minutes) * 60_000);
  let failed = 0;

  const { rows } = await pool.query<{ events: number; sessions: number }>(
    `select count(*)::int as events, count(*) filter (where is_new_session)::int as sessions
     from events where created_at >= $1`,
    [since],
  );

  console.log(
    `${rows[0].events.toLocaleString("en")} events and ${rows[0].sessions.toLocaleString("en")} sessions since ${since.toISOString()}\n`,
  );

  for (const [name, query] of CHECKS) {
    const result = await pool.query<{ count: string }>(
      `with recent as (
         select distinct session_id from events
         where created_at >= $1 and is_new_session
       )
       ${query}`,
      [since],
    );

    const violations = Number(result.rows[0].count);

    if (violations > 0) {
      failed++;
    }

    console.log(
      `${violations === 0 ? "ok  " : "FAIL"} ${name}${violations ? `: ${violations}` : ""}`,
    );
  }

  if (failed > 0) {
    process.exitCode = 1;
  }
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
