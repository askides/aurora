import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "~/db/schema";

/**
 * Cached on globalThis so `react-router dev` HMR doesn't open a new pool on
 * every reload.
 */
const globalForDb = globalThis as unknown as {
  pool: Pool | undefined;
};

function createPool() {
  const connectionString = process.env.DATABASE_URL;

  if (!connectionString) {
    throw new Error("DATABASE_URL is not set");
  }

  const pool = new Pool({ connectionString });

  // pg emits 'error' on the pool when an *idle* client fails — a database
  // restart, a failover, an idle_session_timeout, a pooler dropping the TCP
  // connection. Node throws on an 'error' event with no listener, which would
  // take the whole server down rather than the one dead connection. The Prisma
  // adapter this replaced installed such a handler; without it the port would
  // have been a regression.
  pool.on("error", (error) => {
    console.error("[db] idle client error", error);
  });

  return pool;
}

type Database = NodePgDatabase<typeof schema> & { $client: Pool };

let instance: Database | undefined;

/**
 * The database, connected on first use rather than at import.
 *
 * Importing this module is cheap and never throws, so a test that only touches
 * code beside a query, or that stubs `pg`, doesn't need a DATABASE_URL, and a
 * suite can still point DATABASE_URL somewhere else before its first query.
 */
function connect(): Database {
  if (instance) {
    return instance;
  }

  const pool = globalForDb.pool ?? createPool();

  if (process.env.NODE_ENV !== "production") {
    globalForDb.pool = pool;
  }

  instance = drizzle(pool, { schema, casing: "snake_case" });

  return instance;
}

/**
 * Stands in for the drizzle instance so call sites keep writing `db.select()`.
 * Every property read is forwarded to the real one, created on the first read.
 */
export const db = new Proxy({} as Database, {
  get(_target, property) {
    const target = connect();
    const value: unknown = Reflect.get(target, property, target);

    return typeof value === "function" ? value.bind(target) : value;
  },
});

export { schema };
