/**
 * Times every query a dashboard render runs, against whatever the database
 * holds, through the same functions the loader calls. Run it after
 * `pnpm loadtest:seed`.
 *
 *   pnpm loadtest:queries                    # the largest site, every window
 *   pnpm loadtest:queries --runs 10 --site <website id>
 *   pnpm loadtest:queries --windows 7d,30d
 *   pnpm loadtest:queries --raw              # ignore the daily totals
 *
 * Each window is run once to warm the cache and then `--runs` times; the
 * report is the median and the slowest run, per query and for the whole
 * render (the loader runs all of them at once, so a render costs about its
 * slowest query plus the wait for a pool connection).
 */
import { parseArgs } from "node:util";
import { sql } from "drizzle-orm";
import { loadDashboard } from "~/features/analytics/server/loader.server";
import {
  BREAKDOWN_DIMENSIONS,
  getWebsiteBreakdown,
  getWebsiteCustomEvents,
  getWebsiteStatistics,
  getWebsiteViewsTimeSeries,
} from "~/features/analytics/server/queries.server";
import { rolledDays } from "~/features/analytics/server/rollup-window.server";
import { getRolledUntil } from "~/features/analytics/server/rollups.server";
import { db, reportsDb } from "~/platform/db/client.server";

const { values: args } = parseArgs({
  options: {
    site: { type: "string" },
    runs: { type: "string", default: "5" },
    windows: { type: "string", default: "24h,7d,30d,90d,365d" },
    // Read every query from raw events, as before the daily totals existed.
    raw: { type: "boolean", default: false },
  },
});

const RUNS = Number(args.runs);
const DAY_MS = 86_400_000;

const ALL_WINDOWS = [
  { label: "24h", days: 1 },
  { label: "7d", days: 7 },
  { label: "30d", days: 30 },
  { label: "90d", days: 90 },
  // The longest custom window the loader accepts.
  { label: "365d", days: 365 },
];

const WINDOWS = ALL_WINDOWS.filter((window) => {
  return args.windows.split(",").includes(window.label);
});

async function time(run: () => Promise<unknown>) {
  const started = performance.now();

  await run();

  return performance.now() - started;
}

async function sample(run: () => Promise<unknown>) {
  await run();

  const samples: number[] = [];

  for (let index = 0; index < RUNS; index++) {
    samples.push(await time(run));
  }

  samples.sort((a, b) => {
    return a - b;
  });

  return { median: samples[Math.floor(samples.length / 2)], max: samples.at(-1) ?? 0 };
}

function ms(value: number) {
  return `${Math.round(value).toLocaleString("en")}ms`;
}

async function main() {
  const site =
    args.site ??
    (
      await db.execute<{ website_id: string }>(
        sql`select website_id from events group by 1 order by count(*) desc limit 1`,
      )
    ).rows[0]?.website_id;

  if (!site) {
    throw new Error("No events to benchmark. Run pnpm loadtest:seed first.");
  }

  const [{ total }] = (
    await db.execute<{ total: number }>(sql`select count(*)::int as total from events`)
  ).rows;

  const [{ rows: siteRows }] = (
    await db.execute<{ rows: number }>(
      sql`select count(*)::int as rows from events where website_id = ${site}`,
    )
  ).rows;

  const rolledUntil = args.raw ? null : await getRolledUntil(site);

  console.log(
    `site ${site}: ${siteRows.toLocaleString("en")} of ${total.toLocaleString("en")} events, ${RUNS} runs per query, ${rolledUntil === null ? "raw events only" : `daily totals until ${new Date(rolledUntil).toISOString().slice(0, 10)}`}\n`,
  );

  for (const window of WINDOWS) {
    const end = Date.now();
    const start = end - window.days * DAY_MS;
    const filters = { start, end, rolled: rolledDays(start, end, rolledUntil) };

    const [{ inWindow }] = (
      await db.execute<{ inWindow: number }>(
        sql`select count(*)::int as "inWindow" from events
            where website_id = ${site} and created_at >= ${new Date(filters.start)}
              and created_at < ${new Date(filters.end)}`,
      )
    ).rows;

    const unit = window.days <= 2 ? "hour" : "day";

    const queries: [string, () => Promise<unknown>][] = [
      [
        "statistics",
        () => {
          return getWebsiteStatistics(site, filters);
        },
      ],
      [
        "timeseries",
        () => {
          return getWebsiteViewsTimeSeries(site, { ...filters, unit, tz: "Europe/Rome" });
        },
      ],
      [
        "goals",
        () => {
          return getWebsiteCustomEvents(site, filters);
        },
      ],
      ...BREAKDOWN_DIMENSIONS.map((dimension): [string, () => Promise<unknown>] => {
        return [
          `breakdown ${dimension}`,
          () => {
            return getWebsiteBreakdown(site, dimension, filters);
          },
        ];
      }),
    ];

    console.log(`${window.label} (${inWindow.toLocaleString("en")} events in the window)`);

    for (const [name, run] of queries) {
      const { median, max } = await sample(run);

      console.log(
        `  ${name.padEnd(24)} median ${ms(median).padStart(9)}  max ${ms(max).padStart(9)}`,
      );
    }

    // The loader always reads the daily totals it finds, so it is only timed
    // when they are in use.
    if (args.raw) {
      continue;
    }

    // The whole render as the loader runs it: 17 statements at once, sharing
    // the pool. Ranges past 30 days go through ?from&to like the date picker.
    const url = new URL(
      `http://loadtest/?from=${filters.start}&to=${filters.end}&tz=Europe%2FRome`,
    );

    const render = await sample(() => {
      return loadDashboard(site, url);
    });

    console.log(
      `  ${"whole dashboard".padEnd(24)} median ${ms(render.median).padStart(9)}  max ${ms(render.max).padStart(9)}\n`,
    );
  }
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await Promise.all([db.$client.end(), reportsDb.$client.end()]);
  });
