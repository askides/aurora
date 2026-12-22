/**
 * Boots the production build for the browser suite, against a database of its
 * own.
 *
 * The suite runs `build/server/index.js` under `NODE_ENV=production`, the way
 * the Docker image does, rather than `react-router dev`: the build is what
 * ships, and production is where the secure cookie, the required salt and the
 * strict ingest origin check switch on.
 *
 * The database is `aurora_e2e` on the same server as DATABASE_URL (or
 * AURORA_TEST_DATABASE_URL), dropped and created from scratch at every start
 * and migrated with the real migrations. It is left in place when the run ends,
 * so a failure can be looked at afterwards; the next run replaces it. The
 * database in DATABASE_URL itself is never written to.
 */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Client } from "pg";
import { APP_PORT, COUNTRY_HEADER, IP_HEADER } from "./env";

const WEB = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const SERVER_BUILD = resolve(WEB, "build/server/index.js");
const SERVE_BIN = resolve(WEB, "node_modules/@react-router/serve/bin.cjs");
const ENV_FILE = resolve(WEB, ".env");
const SCRATCH = "aurora_e2e";

if (existsSync(ENV_FILE)) {
  process.loadEnvFile(ENV_FILE);
}

const serverUrl = process.env.AURORA_TEST_DATABASE_URL ?? process.env.DATABASE_URL;

if (!serverUrl) {
  throw new Error(
    "The browser suite needs a Postgres server. Set DATABASE_URL (apps/web/.env works) " +
      "or AURORA_TEST_DATABASE_URL; it creates its own database there.",
  );
}

if (!existsSync(SERVER_BUILD)) {
  throw new Error("No production build to test. Run `pnpm build` first.");
}

const scratchUrl = new URL(serverUrl);

scratchUrl.pathname = `/${SCRATCH}`;

const admin = new Client({ connectionString: serverUrl });

await admin.connect();
await admin.query(`DROP DATABASE IF EXISTS ${SCRATCH} WITH (FORCE)`);
await admin.query(`CREATE DATABASE ${SCRATCH} TEMPLATE template0`);
await admin.end();

const client = new Client({ connectionString: scratchUrl.toString() });

await client.connect();
await migrate(drizzle(client), { migrationsFolder: resolve(WEB, "app/platform/db/migrations") });
await client.end();

const server = spawn(process.execPath, [SERVE_BIN, SERVER_BUILD], {
  cwd: WEB,
  stdio: "inherit",
  env: {
    ...process.env,
    NODE_ENV: "production",
    PORT: String(APP_PORT),
    DATABASE_URL: scratchUrl.toString(),
    SESSION_SECRET: "e2e-session-secret",
    AURORA_SALT: "e2e-salt",
    // Each test browses from addresses and countries of its own choosing, sent
    // in these headers, so visitors are told apart the way a proxy would tell
    // them apart, and no test shares a rate-limit bucket with another.
    AURORA_IP_HEADER: IP_HEADER,
    AURORA_COUNTRY_HEADER: COUNTRY_HEADER,
  },
});

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    server.kill(signal);
  });
}

server.on("exit", (code) => {
  process.exit(code ?? 0);
});
