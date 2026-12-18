/**
 * Fills a database with a year of realistic traffic, for load and performance
 * testing. Not the dev seed (app/platform/db/seed.ts): that one builds a few thousand
 * rows in Node so they can be read on screen; this one has to reach tens of
 * millions, so every row is generated inside Postgres with one
 * `INSERT ... SELECT` per site per day and Node only drives the loop.
 *
 * The shape follows what ingest writes, because a load test over rows ingest
 * could never produce measures the wrong thing:
 *
 * - `visitor_id` rotates daily, and a visitor can open more than one session.
 * - Sessions are 1..N pageviews; a one-page session is a bounce, and only its
 *   first pageview carries `is_new_session`, `is_a_bounce` and acquisition.
 * - Later pageviews of a session carry no referrer and `channel = 'direct'`.
 * - Custom events join a session and never carry a flag, token or duration.
 * - Device, OS and place are per visitor, not per row.
 * - Paths follow a long tail, so the pages panel groups thousands of values.
 *
 * Every run is reproducible: `setseed` is set per site per day.
 *
 *   pnpm loadtest:seed                       # ~19M rows, a few minutes
 *   pnpm loadtest:seed --sessions 2000       # a smaller large site
 *   pnpm loadtest:seed --reset               # drop the previous load-test data first
 */
import { parseArgs } from "node:util";
import { hashSync } from "bcryptjs";
import { Pool, type PoolClient } from "pg";
import { createId } from "~/platform/db/id";

const { values: args } = parseArgs({
  options: {
    // Sessions a day on the large site at the end of the year; the start of the
    // year runs at 60% of it, so the year grows the way a real site does.
    sessions: { type: "string", default: "20000" },
    days: { type: "string", default: "365" },
    // Small sites sharing the instance, so the large one is not the only
    // website_id in the indexes.
    sites: { type: "string", default: "30" },
    "site-sessions": { type: "string", default: "200" },
    reset: { type: "boolean", default: false },
  },
});

const SESSIONS = Number(args.sessions);
const DAYS = Number(args.days);
const SMALL_SITES = Number(args.sites);
const SMALL_SESSIONS = Number(args["site-sessions"]);

const EMAIL = "loadtest@example.com";
const PASSWORD = "loadtest";

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error("DATABASE_URL is not set");
}

const pool = new Pool({ connectionString });

/** Repeated entries are the weights: index into the array uniformly. */
function weighted<T>(entries: [number, T][]): T[] {
  return entries.flatMap(([weight, value]) => {
    return Array.from({ length: weight }, () => {
      return value;
    });
  });
}

type Device = [
  browser: string,
  version: string | null,
  os: string,
  osVersion: string | null,
  device: string,
  screen: string,
];

const DEVICES = weighted<Device>([
  [22, ["Chrome", "139", "Windows", "10", "desktop", "desktop"]],
  [10, ["Chrome", "138", "Windows", "11", "desktop", "laptop"]],
  [10, ["Safari", "18", "macOS", "15", "desktop", "laptop"]],
  [6, ["Chrome", "139", "macOS", "15", "desktop", "desktop"]],
  [4, ["Firefox", "131", "Linux", null, "desktop", "desktop"]],
  [3, ["Firefox", "131", "Windows", "11", "desktop", "laptop"]],
  [5, ["Edge", "139", "Windows", "11", "desktop", "laptop"]],
  [18, ["Mobile Safari", "18", "iOS", "18", "mobile", "mobile"]],
  [14, ["Chrome", "139", "Android", "15", "mobile", "mobile"]],
  [3, ["Samsung Internet", null, "Android", "14", "mobile", "mobile"]],
  [3, ["Mobile Safari", "18", "iPadOS", "18", "tablet", "tablet"]],
  [2, ["Opera", "112", "Windows", "10", "desktop", "laptop"]],
]);

type Place = [country: string | null, locale: string];

const PLACES = weighted<Place>([
  [30, ["US", "en-US"]],
  [8, ["GB", "en-GB"]],
  [6, ["DE", "de-DE"]],
  [5, ["IT", "it-IT"]],
  [5, ["FR", "fr-FR"]],
  [4, ["ES", "es-ES"]],
  [5, ["BR", "pt-BR"]],
  [4, ["JP", "ja-JP"]],
  [7, ["IN", "en-IN"]],
  [3, ["CA", "en-CA"]],
  [3, ["NL", "nl-NL"]],
  [2, ["PL", "pl-PL"]],
  [2, ["SE", "sv-SE"]],
  [2, ["AU", "en-AU"]],
  [6, [null, "en-US"]],
]);

type Source = [
  host: string | null,
  channel: string,
  source: string | null,
  medium: string | null,
  campaign: string | null,
  term: string | null,
  content: string | null,
];

const REFERRAL_HOSTS = Array.from({ length: 400 }, (_, index) => {
  return `blog-${index + 1}.example.org`;
});

/**
 * Weights are out of ~2,500, so each of the 400 long-tail blogs is one entry
 * and the tail together is about a sixth of arrivals.
 */
const SOURCES = weighted<Source>([
  [760, [null, "direct", null, null, null, null, null]],
  [440, ["google.com", "search", null, null, null, null, null]],
  [80, ["bing.com", "search", null, null, null, null, null]],
  [60, ["duckduckgo.com", "search", null, null, null, null, null]],
  [80, ["news.ycombinator.com", "social", null, null, null, null, null]],
  [60, ["x.com", "social", null, null, null, null, null]],
  [60, ["reddit.com", "social", null, null, null, null, null]],
  [40, ["linkedin.com", "social", null, null, null, null, null]],
  [80, ["github.com", "referral", null, null, null, null, null]],
  ...REFERRAL_HOSTS.map((host): [number, Source] => {
    return [1, [host, "referral", null, null, null, null, null]];
  }),
  [60, ["newsletter.example.com", "campaign", "newsletter", "email", "weekly", null, "header"]],
  [40, ["google.com", "campaign", "google", "cpc", "brand", "aurora analytics", "ad-1"]],
  [40, ["google.com", "campaign", "google", "cpc", "generic", "cookie free analytics", "ad-2"]],
  [20, ["x.com", "campaign", "twitter", "social", "launch", null, null]],
]);

const GOALS = weighted<[name: string, paid: boolean]>([
  [6, ["signup_started", false]],
  [3, ["signup_completed", false]],
  [5, ["docs_search", false]],
  [4, ["newsletter_subscribe", false]],
  [2, ["checkout_completed", true]],
]);

/**
 * A long tail of paths. Picked with `floor(n ^ random())`, which is
 * log-uniform: path 1 is the most read and path 3000 the least, roughly the
 * shape a blog's pages panel has.
 */
const PATHS = [
  "/",
  "/pricing",
  "/docs",
  "/blog",
  "/about",
  "/docs/getting-started",
  "/docs/tracker",
  "/signup",
  ...Array.from({ length: 2992 }, (_, index) => {
    return index % 3 === 0 ? `/docs/page-${index}` : `/blog/post-${index}`;
  }),
];

/**
 * One site, one UTC day. `$1..$4` are the site, the day, the session count and
 * the visitor count; the dimension tables come in as aligned arrays so the
 * generator stays one statement.
 */
const DAY_SQL = `
with
dims as (
  select
    $5::text[] as browsers, $6::text[] as browser_versions, $7::text[] as oses,
    $8::text[] as os_versions, $9::text[] as devices, $10::text[] as screens,
    $11::text[] as countries, $12::text[] as locales,
    $13::text[] as hosts, $14::text[] as channels, $15::text[] as utm_sources,
    $16::text[] as utm_mediums, $17::text[] as utm_campaigns, $18::text[] as utm_terms,
    $19::text[] as utm_contents, $20::text[] as paths, $21::text[] as goals,
    $22::boolean[] as paid
),
visitors as (
  select
    v,
    -- Same length and alphabet as the real HMAC id, and unique per site and day.
    left(translate(encode(sha256(convert_to($1 || ':' || $2 || ':' || v, 'UTF8')), 'base64'), '+/', '-_'), 22) as visitor_id,
    1 + floor(random() * cardinality((select devices from dims)))::int as d,
    1 + floor(random() * cardinality((select countries from dims)))::int as p
  from generate_series(1, $4::int) as v
),
sessions as (
  select
    s,
    1 + floor(random() * $4::int)::int as v,
    $2::timestamptz + random() * interval '1 day' as started,
    -- 45% bounce; the rest read 2 + an exponential tail, about 4.5 pages.
    case when random() < 0.45 then 1 else 2 + floor(-ln(1 - random()) * 2.5)::int end as pages,
    1 + floor(random() * cardinality((select hosts from dims)))::int as src,
    left(md5(random()::text || s), 25) as session_id
  from generate_series(1, $3::int) as s
),
ordered as (
  select
    sessions.*,
    visitors.visitor_id, visitors.d, visitors.p,
    row_number() over (partition by sessions.v order by sessions.started) = 1 as first_visit
  from sessions
  join visitors using (v)
),
views as (
  select
    o.*,
    k,
    o.started + make_interval(secs => (k - 1) * 75 + random() * 60) as at,
    dims.paths[floor(power(cardinality(dims.paths), random()))::int] as path
  from ordered as o
  cross join dims
  cross join lateral generate_series(1, o.pages) as k
),
rows as (
  select
    'pageview' as type, null::text as name, path,
    left(md5(random()::text), 21) as view_token,
    visitor_id, session_id,
    first_visit and k = 1 as is_new_visitor,
    k = 1 as is_new_session,
    k = 1 and pages = 1 as is_a_bounce,
    -- 12% of pageviews never get a duration beacon (blocked, crashed, killed).
    case when random() < 0.88 then round((2000 + random() * random() * 400000)::numeric)::float8 end as duration,
    k, src, d, p, at,
    null::jsonb as props, null::numeric as revenue, null::text as currency
  from views
  union all
  select
    'event', dims.goals[g], path, null, visitor_id, session_id,
    false, false, false, null,
    k, src, d, p, at + interval '5 seconds',
    jsonb_build_object('plan', (array['free', 'pro', 'team'])[1 + floor(random() * 3)::int]),
    case when dims.paid[g] then round((9 + random() * 490)::numeric, 2) end,
    case when dims.paid[g] then (array['EUR', 'USD', 'GBP'])[1 + floor(random() * 3)::int] end
  from (
    select views.*, 1 + floor(random() * cardinality((select goals from dims)))::int as g
    from views
    where random() < 0.07
  ) as fired
  cross join dims
)
insert into events (
  id, website_id, type, name, path, view_token, visitor_id, session_id,
  is_new_visitor, is_new_session, is_a_bounce, duration,
  referrer_host, channel, utm_source, utm_medium, utm_campaign, utm_term, utm_content,
  browser, browser_version, os, os_version, device, screen_class, country, locale,
  props, revenue, currency, created_at, updated_at
)
select
  left(md5(random()::text || clock_timestamp()::text), 25), $1, r.type, r.name, r.path,
  r.view_token, r.visitor_id, r.session_id,
  r.is_new_visitor, r.is_new_session, r.is_a_bounce, r.duration,
  -- Acquisition lives on the opening pageview only, exactly as ingest writes it.
  case when r.k = 1 then dims.hosts[r.src] end,
  case when r.k = 1 then dims.channels[r.src] else 'direct' end,
  case when r.k = 1 then dims.utm_sources[r.src] end,
  case when r.k = 1 then dims.utm_mediums[r.src] end,
  case when r.k = 1 then dims.utm_campaigns[r.src] end,
  case when r.k = 1 then dims.utm_terms[r.src] end,
  case when r.k = 1 then dims.utm_contents[r.src] end,
  dims.browsers[r.d], dims.browser_versions[r.d], dims.oses[r.d], dims.os_versions[r.d],
  dims.devices[r.d], dims.screens[r.d], dims.countries[r.p], dims.locales[r.p],
  r.props, r.revenue, r.currency, r.at, r.at
from rows as r
cross join dims
-- The current day only reaches up to now: nothing is ever recorded in the future.
-- And no row past the day's end: the visitor id rotates at midnight, so ingest
-- can never continue a session into the next UTC day.
where r.at < now() and r.at < $2::timestamptz + interval '1 day'
`;

const DIMENSIONS = [
  DEVICES.map((row) => {
    return row[0];
  }),
  DEVICES.map((row) => {
    return row[1];
  }),
  DEVICES.map((row) => {
    return row[2];
  }),
  DEVICES.map((row) => {
    return row[3];
  }),
  DEVICES.map((row) => {
    return row[4];
  }),
  DEVICES.map((row) => {
    return row[5];
  }),
  PLACES.map((row) => {
    return row[0];
  }),
  PLACES.map((row) => {
    return row[1];
  }),
  ...[0, 1, 2, 3, 4, 5, 6].map((column) => {
    return SOURCES.map((row) => {
      return row[column];
    });
  }),
  PATHS,
  GOALS.map((row) => {
    return row[0];
  }),
  GOALS.map((row) => {
    return row[1];
  }),
];

const DAY_MS = 86_400_000;

/**
 * Sessions on day `index` of `days` for a site peaking at `peak`: growth from
 * 60% to 100% over the window, quieter weekends, and +/-10% of noise that is
 * the same on every run.
 */
function sessionsOn(day: Date, index: number, days: number, peak: number) {
  const growth = 0.6 + (0.4 * index) / Math.max(days - 1, 1);
  const weekday = day.getUTCDay();
  const weekend = weekday === 0 || weekday === 6 ? 0.7 : 1;
  const noise = 0.9 + 0.2 * Math.abs(Math.sin(index * 12.9898));

  return Math.max(1, Math.round(peak * growth * weekend * noise));
}

async function seedSite(client: PoolClient, wid: string, peak: number, siteIndex: number) {
  const today = Date.UTC(
    new Date().getUTCFullYear(),
    new Date().getUTCMonth(),
    new Date().getUTCDate(),
  );

  let total = 0;

  for (let index = 0; index < DAYS; index++) {
    const day = new Date(today - (DAYS - 1 - index) * DAY_MS);
    const sessions = sessionsOn(day, index, DAYS, peak);
    // About 1.25 sessions per daily visitor.
    const visitors = Math.max(1, Math.round(sessions / 1.25));

    await client.query("select setseed($1)", [((siteIndex * 1000 + index) % 2000) / 1000 - 1]);

    const result = await client.query(DAY_SQL, [
      wid,
      day.toISOString(),
      sessions,
      visitors,
      ...DIMENSIONS,
    ]);

    total += result.rowCount ?? 0;
  }

  return total;
}

async function main() {
  const client = await pool.connect();

  try {
    const existing = await client.query<{ id: string }>("select id from users where email = $1", [
      EMAIL,
    ]);

    if (existing.rows.length > 0) {
      if (!args.reset) {
        console.log(`${EMAIL} already exists. Pass --reset to delete its data and seed again.`);

        return;
      }

      console.log("deleting the previous load-test data…");
      // The websites cascade to their events.
      await client.query("delete from users where email = $1", [EMAIL]);
    }

    const [user] = (
      await client.query<{ id: string }>(
        `insert into users (id, firstname, lastname, email, password)
         values ($1, 'Load', 'Test', $2, $3) returning id`,
        [createId(), EMAIL, hashSync(PASSWORD, 10)],
      )
    ).rows;

    const sites = [
      { name: "Large site", url: "https://large.example.com", peak: SESSIONS, is_public: true },
      ...Array.from({ length: SMALL_SITES }, (_, index) => {
        return {
          name: `Small site ${index + 1}`,
          url: `https://small-${index + 1}.example.com`,
          peak: SMALL_SESSIONS,
          is_public: false,
        };
      }),
    ];

    const started = Date.now();
    let total = 0;

    for (const [index, site] of sites.entries()) {
      const id = createId();

      await client.query(
        `insert into websites (id, name, url, is_public, share_token, user_id)
         values ($1, $2, $3, $4, $5, $6)`,
        [id, site.name, site.url, site.is_public, createId(), user.id],
      );

      const rows = await seedSite(client, id, site.peak, index);

      total += rows;
      console.log(
        `${site.name} (${id}): ${rows.toLocaleString("en")} events, ${Math.round((Date.now() - started) / 1000)}s`,
      );
    }

    // Autovacuum would get there on its own, but only after the benchmarks have
    // run on a table with no statistics and an empty visibility map.
    console.log("vacuum analyze events…");
    await client.query("vacuum (analyze) events");

    console.log(
      `done: ${total.toLocaleString("en")} events in ${Math.round((Date.now() - started) / 1000)}s. Sign in as ${EMAIL} / ${PASSWORD}.`,
    );
  } finally {
    client.release();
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
