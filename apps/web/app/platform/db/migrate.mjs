/**
 * Creates the tables on an empty database and applies whatever migrations an
 * existing one is missing. `pnpm start` and the Docker image run it before the
 * server, so installing and upgrading Aurora is starting the new version.
 *
 *   node app/platform/db/migrate.mjs
 *
 * Plain JavaScript on the runtime dependencies only: the production image has
 * neither tsx nor drizzle-kit. It keeps its record in the same table
 * `pnpm db:migrate` does, so a database set up with either can go on with the
 * other.
 */
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Client } from "pg";

const MIGRATIONS = resolve(dirname(fileURLToPath(import.meta.url)), "migrations");

/**
 * One fixed key for `pg_advisory_lock`. Two servers started together, or a
 * rolling update, would otherwise both read the record, both find the same
 * migration missing and both run it. The second one waits here instead, then
 * finds nothing left to do.
 */
const LOCK_KEY = 4_157_082_301;

/** How long to wait for a database that is still starting, as in a compose file. */
const CONNECT_TIMEOUT_MS = 60_000;
const RETRY_EVERY_MS = 1000;

/** Errors that mean "not up yet" rather than "wrong address or password". */
const NOT_READY = new Set([
  "ECONNREFUSED",
  "ECONNRESET",
  "ENOTFOUND",
  "EAI_AGAIN",
  // cannot_connect_now: Postgres is accepting connections but still starting.
  "57P03",
]);

function sleep(ms) {
  return new Promise((done) => {
    setTimeout(done, ms);
  });
}

async function connect(connectionString) {
  const deadline = Date.now() + CONNECT_TIMEOUT_MS;
  let announced = false;

  for (;;) {
    const client = new Client({ connectionString, application_name: "aurora-migrate" });

    try {
      await client.connect();

      return client;
    } catch (error) {
      await client.end().catch(() => {});

      if (!NOT_READY.has(error?.code) || Date.now() > deadline) {
        throw error;
      }

      if (!announced) {
        console.log("aurora: waiting for the database to accept connections");
        announced = true;
      }

      await sleep(RETRY_EVERY_MS);
    }
  }
}

async function main() {
  const connectionString = process.env.DATABASE_URL;

  if (!connectionString) {
    throw new Error("DATABASE_URL is not set");
  }

  const client = await connect(connectionString);

  try {
    await client.query("SELECT pg_advisory_lock($1)", [LOCK_KEY]);
    await migrate(drizzle(client), { migrationsFolder: MIGRATIONS });
    console.log("aurora: database is up to date");
  } finally {
    // Ending the session releases the lock, whether or not the migration ran.
    await client.end();
  }
}

try {
  await main();
} catch (error) {
  console.error("aurora: could not prepare the database, so the server was not started.");
  console.error(error);
  process.exit(1);
}
