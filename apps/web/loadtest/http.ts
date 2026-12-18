/**
 * HTTP load test against a running server: the tracker's two endpoints, the
 * public dashboard, or both at once. No dependencies — a closed loop of
 * `--concurrency` workers per scenario, each sending its next request as soon
 * as the last one answered, for `--duration` seconds.
 *
 *   pnpm build && AURORA_IP_HEADER=x-forwarded-for pnpm start   # in one shell
 *   pnpm loadtest:http --scenario ingest
 *   pnpm loadtest:http --scenario dashboard --range LAST_30_DAYS
 *   pnpm loadtest:http --scenario mixed --duration 60
 *
 * The server must trust `x-forwarded-for` (AURORA_IP_HEADER above): every
 * simulated visitor sends from its own address, which is what keeps them out
 * of each other's rate-limit bucket, exactly as real visitors are. Run it
 * against a database seeded with `pnpm loadtest:seed`; the website is the
 * seeded public "Large site" unless `--site` names another.
 */
import { parseArgs } from "node:util";
import { Pool } from "pg";

const { values: args } = parseArgs({
  options: {
    url: { type: "string", default: "http://localhost:3000" },
    scenario: { type: "string", default: "mixed" },
    duration: { type: "string", default: "30" },
    // Workers sending tracker beacons, and workers loading the dashboard.
    concurrency: { type: "string", default: "50" },
    "dashboard-concurrency": { type: "string", default: "5" },
    range: { type: "string", default: "LAST_7_DAYS" },
    site: { type: "string" },
    // Distinct simulated visitors. More of them means fewer continued sessions.
    visitors: { type: "string", default: "20000" },
  },
});

const BASE = args.url.replace(/\/$/, "");
const DURATION_MS = Number(args.duration) * 1000;
const SCENARIO = args.scenario;

if (!["ingest", "dashboard", "mixed"].includes(SCENARIO)) {
  throw new Error(`Unknown scenario ${SCENARIO}: use ingest, dashboard or mixed.`);
}

const USER_AGENTS = [
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/139.0.0.0 Safari/537.36",
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15",
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
  "Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/139.0.0.0 Mobile Safari/537.36",
  "Mozilla/5.0 (X11; Linux x86_64; rv:131.0) Gecko/20100101 Firefox/131.0",
];

const PATHS = ["/", "/pricing", "/docs", "/blog", "/about", "/docs/tracker", "/blog/post-1"];

const REFERRERS = [
  "",
  "",
  "https://www.google.com/",
  "https://news.ycombinator.com/",
  "https://github.com/",
];

type Sample = { ms: number; status: number };

class Recorder {
  samples: Sample[] = [];
  errors = 0;

  add(ms: number, status: number) {
    this.samples.push({ ms, status });
  }

  report(name: string, seconds: number) {
    // A fresh array from map(), so sorting it in place mutates nothing shared.
    // toSorted would need lib: es2023.
    const sorted = this.samples
      .map((sample) => {
        return sample.ms;
      })
      // oxlint-disable-next-line unicorn/no-array-sort
      .sort((a, b) => {
        return a - b;
      });

    const at = (quantile: number) => {
      return sorted.length === 0
        ? 0
        : Math.round(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * quantile))]);
    };

    const statuses = new Map<number, number>();

    for (const sample of this.samples) {
      statuses.set(sample.status, (statuses.get(sample.status) ?? 0) + 1);
    }

    const codes = [...statuses.entries()]
      // oxlint-disable-next-line unicorn/no-array-sort
      .sort((a, b) => {
        return a[0] - b[0];
      })
      .map(([status, count]) => {
        return `${status}: ${count.toLocaleString("en")}`;
      })
      .join(", ");

    console.log(
      `${name.padEnd(10)} ${this.samples.length.toLocaleString("en").padStart(8)} requests  ${(this.samples.length / seconds).toFixed(1).padStart(8)} req/s  p50 ${at(0.5)}ms  p95 ${at(0.95)}ms  p99 ${at(0.99)}ms  max ${at(1)}ms`,
    );
    console.log(
      `${"".padEnd(10)} statuses ${codes || "none"}${this.errors ? `, network errors: ${this.errors}` : ""}`,
    );
  }
}

async function timed(recorder: Recorder, request: () => Promise<Response>) {
  const started = performance.now();

  try {
    const response = await request();

    // Drained, or the connection is not reused.
    await response.arrayBuffer();
    recorder.add(performance.now() - started, response.status);

    return response.status;
  } catch {
    recorder.errors++;

    return 0;
  }
}

function pick<T>(values: T[]) {
  return values[Math.floor(Math.random() * values.length)];
}

/** A stable address per simulated visitor, out of 10.0.0.0/8. */
function address(visitor: number) {
  return `10.${(visitor >> 16) & 255}.${(visitor >> 8) & 255}.${visitor & 255}`;
}

function beacon(path: string, visitor: number, body: unknown) {
  return fetch(`${BASE}${path}`, {
    method: "POST",
    // What sendBeacon sends: no preflight, text/plain.
    headers: {
      "content-type": "text/plain;charset=UTF-8",
      "user-agent": USER_AGENTS[visitor % USER_AGENTS.length],
      "x-forwarded-for": address(visitor),
    },
    body: JSON.stringify(body),
  });
}

/**
 * One worker plays visitors: a pageview, its duration beacon most of the time,
 * and a custom event now and then. Picking from a fixed pool of visitors means
 * many pageviews land in a session that is still open, which is the path that
 * takes the advisory lock and clears a bounce.
 */
async function ingestWorker(
  wid: string,
  until: number,
  pageviews: Recorder,
  durations: Recorder,
  goals: Recorder,
) {
  const visitors = Number(args.visitors);

  while (performance.now() < until) {
    const visitor = Math.floor(Math.random() * visitors);
    const vid = crypto.randomUUID().replaceAll("-", "").slice(0, 21);

    await timed(pageviews, () => {
      return beacon("/collect", visitor, {
        wid,
        type: "pageview",
        vid,
        path: pick(PATHS),
        referrer: pick(REFERRERS),
        language: "en-US",
        screen: pick([390, 820, 1440, 1920]),
      });
    });

    if (Math.random() < 0.85) {
      await timed(durations, () => {
        return beacon("/collect/duration", visitor, {
          wid,
          vid,
          duration: Math.round(1000 + Math.random() * 120_000),
        });
      });
    }

    if (Math.random() < 0.07) {
      await timed(goals, () => {
        return beacon("/collect", visitor, {
          wid,
          type: "event",
          name: "signup_started",
          vid,
          path: "/signup",
          props: { plan: "pro" },
        });
      });
    }
  }
}

async function dashboardWorker(token: string, until: number, recorder: Recorder) {
  while (performance.now() < until) {
    const status = await timed(recorder, () => {
      return fetch(`${BASE}/share/${token}?range=${args.range}&tz=Europe%2FRome`);
    });

    if (status === 404) {
      throw new Error(
        "The share link stopped working: the site was made private or given a new link.",
      );
    }
  }
}

async function largestPublicSite() {
  const connectionString = process.env.DATABASE_URL;

  if (!connectionString) {
    throw new Error("Pass --site, or set DATABASE_URL so the largest public site can be found.");
  }

  const pool = new Pool({ connectionString });

  try {
    const { rows } = await pool.query<{ id: string }>(
      `select w.id from websites w
       where w.is_public
       order by (select count(*) from events e where e.website_id = w.id) desc
       limit 1`,
    );

    if (!rows[0]) {
      throw new Error("No public website. Run pnpm loadtest:seed first.");
    }

    return rows[0].id;
  } finally {
    await pool.end();
  }
}

/** The share link's token: the public dashboard is addressed by it, not by the site id. */
async function shareToken(wid: string) {
  const connectionString = process.env.DATABASE_URL;

  if (!connectionString) {
    throw new Error("Set DATABASE_URL so the site's share link can be looked up.");
  }

  const pool = new Pool({ connectionString });

  try {
    const { rows } = await pool.query<{ share_token: string }>(
      `select share_token from websites where id = $1 and is_public`,
      [wid],
    );

    if (!rows[0]) {
      throw new Error(`The dashboard of ${wid} is not public: seed with pnpm loadtest:seed.`);
    }

    return rows[0].share_token;
  } finally {
    await pool.end();
  }
}

async function main() {
  const wid = args.site ?? (await largestPublicSite());
  const until = performance.now() + DURATION_MS;

  const pageviews = new Recorder();
  const durations = new Recorder();
  const goals = new Recorder();
  const dashboards = new Recorder();

  const workers: Promise<void>[] = [];

  if (SCENARIO !== "dashboard") {
    for (let index = 0; index < Number(args.concurrency); index++) {
      workers.push(ingestWorker(wid, until, pageviews, durations, goals));
    }
  }

  if (SCENARIO !== "ingest") {
    const token = await shareToken(wid);

    for (let index = 0; index < Number(args["dashboard-concurrency"]); index++) {
      workers.push(dashboardWorker(token, until, dashboards));
    }
  }

  console.log(
    `${SCENARIO} against ${BASE}, site ${wid}, ${args.duration}s` +
      (SCENARIO === "ingest" ? "" : `, dashboard ${args.range} x${args["dashboard-concurrency"]}`) +
      (SCENARIO === "dashboard" ? "" : `, ${args.concurrency} beacon workers`),
  );

  const started = performance.now();

  await Promise.all(workers);

  const seconds = (performance.now() - started) / 1000;

  if (SCENARIO !== "dashboard") {
    pageviews.report("pageview", seconds);
    durations.report("duration", seconds);
    goals.report("goal", seconds);
  }

  if (SCENARIO !== "ingest") {
    dashboards.report("dashboard", seconds);
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
