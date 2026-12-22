import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool, type PoolConfig } from "pg";
import * as schema from "~/platform/db/schema";

/**
 * Cached on globalThis so `react-router dev` HMR doesn't open new pools on
 * every reload.
 */
const globalForDb = globalThis as unknown as {
  pools: Partial<Record<PoolName, Pool>> | undefined;
};

/**
 * Two pools, because the two halves of the app want opposite things from one.
 *
 * Ingest is many tiny statements that must answer in milliseconds: every
 * tracker beacon waits on one, and a beacon that waits long enough is a
 * pageview lost. A dashboard render is 17 statements at once that each scan
 * the whole window, seconds apiece on a large site and a long range. On one
 * shared pool of 10 a single render took every connection, and every beacon
 * behind it queued until the render finished. Measured against 15.6M events on
 * one site: with two people on its 30 day dashboard, ingest fell from 310
 * pageviews/s at a p99 of 264ms to 1.5/s at a p50 of 14.7s.
 *
 * - `app` serves ingest, sign-in and the websites pages, as before.
 * - `reports` serves the dashboard and the websites overview. It is smaller, so renders
 *   queue behind each other instead of in front of ingest, and its statements
 *   are bounded: a range that cannot finish in time fails that one render
 *   rather than holding a connection, and the CPU behind it, indefinitely. The
 *   public dashboard is anonymous, so without the bound anyone could pin the
 *   database by asking a public site for a year.
 *
 * JIT is off on `reports`. Every panel costs more than `jit_above_cost` on a
 * large site, so each one paid 300-400ms of LLVM compilation on every render,
 * which no rerun amortises: across a 7 day render on 380k events, 2.6s -> 1.8s.
 */
const POOLS = {
  // Named so pg_stat_activity can tell an operator which half is busy.
  app: { max: 10, application_name: "aurora" },
  reports: {
    max: 4,
    application_name: "aurora-reports",
    statement_timeout: 30_000,
    options: "-c jit=off",
  },
} satisfies Record<string, PoolConfig>;

type PoolName = keyof typeof POOLS;

function createPool(name: PoolName) {
  const connectionString = process.env.DATABASE_URL;

  if (!connectionString) {
    throw new Error("DATABASE_URL is not set");
  }

  const pool = new Pool({ connectionString, ...POOLS[name] });

  // pg emits 'error' on the pool when an *idle* client fails — a database
  // restart, a failover, an idle_session_timeout, a pooler dropping the TCP
  // connection. Node throws on an 'error' event with no listener, which would
  // take the whole server down rather than the one dead connection. The Prisma
  // adapter this replaced installed such a handler; without it the port would
  // have been a regression.
  pool.on("error", (error) => {
    console.error(`[db] idle ${name} client error`, error);
  });

  return pool;
}

/** Under Docker's ten seconds between its stop signal and its kill. */
const SHUTDOWN_GRACE_MS = 8000;

let closesOnStop = false;

/**
 * Lets the process end when it is asked to stop.
 *
 * react-router-serve answers SIGTERM by closing its listener and then waits for
 * the event loop to empty, which idle database connections never let it do:
 * `docker stop` sat out its full timeout and killed the server mid-request.
 * Ending a pool waits for the queries in flight and takes no new ones, so the
 * requests being answered finish and the process exits on its own. The timer
 * is for anything else that would hold it open, and is not itself a reason to
 * stay.
 */
function closePoolsOnStop(open: () => Pool[]) {
  if (closesOnStop) {
    return;
  }

  closesOnStop = true;

  for (const signal of ["SIGTERM", "SIGINT"] as const) {
    process.once(signal, () => {
      setTimeout(() => {
        process.exit(0);
      }, SHUTDOWN_GRACE_MS).unref();

      for (const pool of open()) {
        pool.end().catch((error: unknown) => {
          console.error("[db] closing a pool on shutdown failed", error);
        });
      }
    });
  }
}

type Database = NodePgDatabase<typeof schema> & { $client: Pool };

const instances: Partial<Record<PoolName, Database>> = {};

/**
 * A database, connected on first use rather than at import.
 *
 * Importing this module is cheap and never throws, so a test that only touches
 * code beside a query, or that stubs `pg`, doesn't need a DATABASE_URL, and a
 * suite can still point DATABASE_URL somewhere else before its first query.
 */
function connect(name: PoolName): Database {
  const existing = instances[name];

  if (existing) {
    return existing;
  }

  const cached = globalForDb.pools?.[name];
  const pool = cached ?? createPool(name);

  if (process.env.NODE_ENV !== "production") {
    globalForDb.pools = { ...globalForDb.pools, [name]: pool };
  } else {
    // Production only: in development Vite owns the process and its signals.
    closePoolsOnStop(() => {
      return Object.values(instances).map((instance) => {
        return instance.$client;
      });
    });
  }

  const instance = drizzle(pool, { schema, casing: "snake_case" });

  instances[name] = instance;

  return instance;
}

/**
 * Stands in for the drizzle instance so call sites keep writing `db.select()`.
 * Every property read is forwarded to the real one, created on the first read.
 */
function lazy(name: PoolName) {
  return new Proxy({} as Database, {
    get(_target, property) {
      const target = connect(name);
      const value: unknown = Reflect.get(target, property, target);

      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}

/** Ingest, auth and the websites pages. */
export const db = lazy("app");

/** The dashboard's queries. See POOLS for why they are kept apart. */
export const reportsDb = lazy("reports");

export { schema };
