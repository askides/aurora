/**
 * The daily totals have to give the dashboard the numbers raw events give it,
 * to the visitor, or they are a faster way to show wrong figures.
 *
 * So this fills a real Postgres with a few days of varied traffic, rolls it up
 * with the real job, and asks every metric the same questions twice: once
 * reading only raw events, once through the totals with raw events at the
 * edges. Windows start and end mid-day and on midnight, the chart is bucketed
 * in zones with half-hour and DST offsets, and every panel is compared.
 *
 * Like collect.e2e.test.ts it runs in a scratch database created beside the one
 * in DATABASE_URL (or AURORA_TEST_DATABASE_URL) and dropped afterwards, and it
 * skips when no Postgres is reachable.
 */
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { events } from "~/platform/db/schema";
import { DAY_MS, rolledDays, utcDay } from "../rollup-window.server";

const HERE = dirname(fileURLToPath(import.meta.url));
const WEB = resolve(HERE, "../../../../..");
const MIGRATIONS = resolve(WEB, "app/platform/db/migrations");
const ENV_FILE = resolve(WEB, ".env");

function serverUrl(): string {
  const inherited = process.env.DATABASE_URL;

  if (existsSync(ENV_FILE)) {
    delete process.env.DATABASE_URL;
    process.loadEnvFile(ENV_FILE);
  }

  return process.env.AURORA_TEST_DATABASE_URL ?? process.env.DATABASE_URL ?? inherited ?? "";
}

const SERVER_URL = serverUrl();

async function reachable(url: string) {
  if (!url) {
    return false;
  }

  const client = new Client({ connectionString: url, connectionTimeoutMillis: 3_000 });

  try {
    await client.connect();

    return true;
  } catch {
    return false;
  } finally {
    await client.end().catch(() => {});
  }
}

const REACHABLE = await reachable(SERVER_URL);

if (!REACHABLE) {
  console.warn(
    `[rollups.e2e] skipped: no Postgres at ${SERVER_URL || "<unset>"}. Start one with` +
      " `docker compose up -d --wait`, or set AURORA_TEST_DATABASE_URL.",
  );
}

const e2e = REACHABLE ? describe : describe.skip;

const SCRATCH = `aurora_rollups_${randomBytes(6).toString("hex")}`;

/** Deterministic, so a failure reproduces: mulberry32. */
function prng(seed: number) {
  let state = seed;

  return () => {
    state = (state + 0x6d2b79f5) | 0;

    let t = Math.imul(state ^ (state >>> 15), 1 | state);

    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;

    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

const HOUR_MS = 3_600_000;
const NOW = Date.now();
const TODAY = utcDay(NOW);
/** Six days of traffic, the oldest starting at a midnight five days back. */
const FIRST_DAY = TODAY - 5 * DAY_MS;

e2e("daily totals against raw events", () => {
  let admin: Client;
  let database: typeof import("~/platform/db/client.server");
  let queries: typeof import("../queries.server");
  let rollups: typeof import("../rollups.server");
  let wid: string;

  beforeAll(async () => {
    admin = new Client({ connectionString: SERVER_URL });
    await admin.connect();
    await admin.query(`CREATE DATABASE "${SCRATCH}" TEMPLATE template0`);

    const url = new URL(SERVER_URL);

    url.pathname = `/${SCRATCH}`;
    process.env.DATABASE_URL = url.href;

    database = await import("~/platform/db/client.server");
    queries = await import("../queries.server");
    rollups = await import("../rollups.server");

    await migrate(database.db, { migrationsFolder: MIGRATIONS });

    const users = await import("~/features/auth/server/queries.server");
    const sites = await import("~/features/sites/server/queries.server");

    const user = await users.createUser({
      firstname: "Rollup",
      lastname: "Test",
      email: "rollups@aurora.test",
      password: "not-a-real-password",
    });

    const site = await sites.createWebsite({
      name: "Rollups",
      url: "https://rollups.test",
      is_public: false,
      user_id: user.id,
    });

    wid = site.id;
    await database.db.insert(events).values(traffic(wid));
  }, 120_000);

  afterAll(async () => {
    try {
      await Promise.all([database?.db.$client.end(), database?.reportsDb.$client.end()]);
    } finally {
      for (let attempt = 0; attempt < 50; attempt += 1) {
        try {
          await admin.query(`DROP DATABASE IF EXISTS "${SCRATCH}"`);
          break;
        } catch {
          await new Promise((done) => {
            setTimeout(done, 100);
          });
        }
      }

      await admin.query(`DROP DATABASE IF EXISTS "${SCRATCH}" WITH (FORCE)`);
      await admin.end();
    }
  }, 30_000);

  it("rolls up every finished day, once, and stops at the unfinished ones", async () => {
    const rolled = await rollups.rollUp(wid, { now: NOW });
    const until = await rollups.getRolledUntil(wid);

    // Every day from the first one up to the last that has been over for two
    // hours; today never is.
    expect(until).toBe(utcDay(NOW - 2 * HOUR_MS));
    expect(rolled).toBe((until! - FIRST_DAY) / DAY_MS);
    // A second run has nothing left to do.
    expect(await rollups.rollUp(wid, { now: NOW })).toBe(0);
  });

  const WINDOWS = [
    { name: "mid-day to now", start: FIRST_DAY + 7.5 * HOUR_MS, end: NOW },
    { name: "midnight to midnight", start: FIRST_DAY + DAY_MS, end: TODAY - DAY_MS },
    { name: "mid-day to mid-day", start: FIRST_DAY + 13 * HOUR_MS, end: TODAY - 30 * HOUR_MS },
  ];

  describe.each(WINDOWS)("$name", (window) => {
    const both = async <T>(
      ask: (filters: { start: number; end: number; rolled: never }) => Promise<T>,
    ) => {
      const until = await rollups.getRolledUntil(wid);
      const rolled = rolledDays(window.start, window.end, until);

      // The comparison is only worth something when the totals are used.
      expect(rolled).not.toBeNull();

      const raw = await ask({ start: window.start, end: window.end, rolled: null as never });
      const fast = await ask({ start: window.start, end: window.end, rolled: rolled as never });

      return { raw, fast };
    };

    it("gives the same headline figures", async () => {
      const { raw, fast } = await both((filters) => {
        return queries.getWebsiteStatistics(wid, filters);
      });

      expect(raw.visits).toBeGreaterThan(0);
      expect({ ...fast, avgDuration: null, avgScroll: null }).toEqual({
        ...raw,
        avgDuration: null,
        avgScroll: null,
      });
      // Summed in a different order, so equal to the last few bits.
      expect(fast.avgDuration).toBeCloseTo(raw.avgDuration ?? Number.NaN, 6);
      expect(fast.avgScroll).toBeCloseTo(raw.avgScroll ?? Number.NaN, 9);
    });

    it("gives the same rows in every panel", async () => {
      for (const dimension of queries.BREAKDOWN_DIMENSIONS) {
        const { raw, fast } = await both((filters) => {
          return queries.getWebsiteBreakdown(wid, dimension, filters);
        });

        expect({ dimension, empty: raw.rows.length === 0 }).toEqual({ dimension, empty: false });
        expect({ dimension, ...fast }).toEqual({ dimension, ...raw });
      }
    });

    it("gives the same exit pages", async () => {
      const { raw, fast } = await both((filters) => {
        return queries.getWebsiteExitPages(wid, filters);
      });

      expect(raw.rows.length).toBeGreaterThan(0);
      expect(fast).toEqual(raw);
    });

    it("gives the same goals and revenue", async () => {
      const { raw, fast } = await both((filters) => {
        return queries.getWebsiteCustomEvents(wid, filters);
      });

      expect(
        raw.some((goal) => {
          return goal.revenue.length > 1;
        }),
      ).toBe(true);
      expect(fast).toEqual(raw);
    });

    for (const tz of ["UTC", "Asia/Kolkata", "Asia/Kathmandu", "America/Vancouver"]) {
      for (const unit of ["day", "hour"]) {
        it(`draws the same chart by ${unit} in ${tz}`, async () => {
          const { raw, fast } = await both((filters) => {
            return queries.getWebsiteViewsTimeSeries(wid, { ...filters, unit, tz });
          });

          expect(fast).toEqual(raw);
        });
      }
    }
  });

  it("re-rolling a day replaces its totals instead of adding to them", async () => {
    const until = await rollups.getRolledUntil(wid);
    const window = { start: FIRST_DAY, end: until! };
    const rolled = rolledDays(window.start, window.end, until);
    const before = await queries.getWebsiteStatistics(wid, { ...window, rolled });

    await database.db.execute(
      `update rollup_progress set rolled_until = '${new Date(FIRST_DAY).toISOString().slice(0, 10)}'` as never,
    );
    await rollups.rollUp(wid, { now: NOW });

    expect(await queries.getWebsiteStatistics(wid, { ...window, rolled })).toEqual(before);
  });
});

/**
 * Six days of visits shaped like ingest's: daily visitor ids, sessions of one
 * or more pageviews inside one UTC day with the flags on the opening one,
 * acquisition on the opening pageview, nulls in every nullable column, custom
 * events with revenue in two currencies. Up to now, never past it.
 */
const NO_UTM = {
  utm_source: null,
  utm_medium: null,
  utm_campaign: null,
  utm_term: null,
  utm_content: null,
};

function traffic(wid: string) {
  const random = prng(20261218);

  const pick = <T>(values: T[]) => {
    return values[Math.floor(random() * values.length)];
  };

  const rows: (typeof events.$inferInsert)[] = [];
  let serial = 0;

  for (let dayMs = FIRST_DAY; dayMs <= TODAY; dayMs += DAY_MS) {
    const seen = new Set<string>();

    for (let session = 0; session < 120; session++) {
      const visitor = `v${dayMs}-${Math.floor(random() * 80)}`;
      const sessionId = `s${dayMs}-${session}`;
      const pages = random() < 0.4 ? 1 : 2 + Math.floor(random() * 4);
      // Inside the day with room for every page, so no session crosses midnight.
      let at = dayMs + Math.floor(random() * (DAY_MS - pages * 120_000 - 1));

      const source = pick([
        { referrer_host: null, channel: "direct" as const, ...NO_UTM },
        { referrer_host: "google.com", channel: "search" as const, ...NO_UTM },
        { referrer_host: "x.com", channel: "social" as const, ...NO_UTM },
        {
          referrer_host: "news.test",
          channel: "campaign" as const,
          utm_source: "news",
          utm_medium: "email",
          utm_campaign: "launch",
          utm_term: pick(["a", "b"]),
          utm_content: "header",
        },
      ]);

      const device = pick([
        {
          browser: "Chrome",
          os: "Windows",
          device: "desktop" as const,
          screen_class: "desktop" as const,
        },
        {
          browser: "Safari",
          os: "iOS",
          device: "mobile" as const,
          screen_class: "mobile" as const,
        },
        { browser: null, os: null, device: null, screen_class: null },
      ]);

      const place = pick([
        { country: "IT", locale: "it-IT" },
        { country: "US", locale: "en-US" },
        { country: null, locale: null },
      ]);

      for (let page = 0; page < pages && at < NOW; page++) {
        const opening = page === 0;

        rows.push({
          id: `e${serial++}`,
          website_id: wid,
          type: "pageview",
          path: pick(["/", "/pricing", "/docs", "/blog/a", "/blog/b", "/blog/c"]),
          view_token: `t${serial}`,
          visitor_id: visitor,
          session_id: sessionId,
          is_new_visitor: opening && !seen.has(visitor),
          is_new_session: opening,
          is_a_bounce: opening && pages === 1,
          duration: random() < 0.85 ? Math.floor(random() * 300_000) : null,
          scroll_depth: random() < 0.7 ? Math.floor(random() * 101) : null,
          ...(opening ? source : { referrer_host: null, channel: "direct" as const, ...NO_UTM }),
          ...device,
          ...place,
          created_at: new Date(at),
        });

        seen.add(visitor);

        if (random() < 0.15) {
          const paid = random() < 0.5;

          rows.push({
            id: `e${serial++}`,
            website_id: wid,
            type: "event",
            name: pick(["signup", "checkout", "download"]),
            path: "/",
            visitor_id: visitor,
            session_id: sessionId,
            channel: "direct",
            revenue: paid ? Math.round(random() * 10_000) / 100 : null,
            currency: paid ? pick(["EUR", "USD"]) : null,
            created_at: new Date(at + 1_000),
          });
        }

        at += 60_000 + Math.floor(random() * 60_000);
      }
    }
  }

  return rows;
}
