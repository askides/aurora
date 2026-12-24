/**
 * migrate.mjs is what stands between `docker run` and a working install: the
 * image has no other way to create its tables. So this runs the real script as
 * its own process, the way the image does, against a real and empty Postgres.
 *
 * Like collect.e2e.test.ts it uses a scratch database created beside the one
 * in DATABASE_URL (or AURORA_TEST_DATABASE_URL) and dropped afterwards, and it
 * skips when no Postgres is reachable.
 */
import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const HERE = dirname(fileURLToPath(import.meta.url));
const WEB = resolve(HERE, "../../../..");
const SCRIPT = resolve(HERE, "../migrate.mjs");
const MIGRATIONS = resolve(HERE, "../migrations");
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
    `[migrate.e2e] skipped: no Postgres at ${SERVER_URL || "<unset>"}. Start one with` +
      " `docker compose up -d --wait`, or set AURORA_TEST_DATABASE_URL.",
  );
}

const e2e = REACHABLE ? describe : describe.skip;

const SCRATCH = `aurora_migrate_${randomBytes(4).toString("hex")}`;

function scratchUrl() {
  const url = new URL(SERVER_URL);

  url.pathname = `/${SCRATCH}`;

  return url.toString();
}

type Run = { code: number; output: string };

/** Runs the script the way the image does: its own process, configured by env. */
function run(env: Record<string, string>): Promise<Run> {
  return new Promise((done) => {
    execFile(
      process.execPath,
      [SCRIPT],
      { env: { PATH: process.env.PATH ?? "", ...env } },
      (error, stdout, stderr) => {
        const code = error && typeof error.code === "number" ? error.code : 0;

        done({ code, output: `${stdout}${stderr}` });
      },
    );
  });
}

async function query<Row extends Record<string, unknown>>(sql: string) {
  const client = new Client({ connectionString: scratchUrl() });

  await client.connect();

  try {
    const result = await client.query<Row>(sql);

    return result.rows;
  } finally {
    await client.end();
  }
}

e2e("migrate.mjs", () => {
  beforeAll(async () => {
    const admin = new Client({ connectionString: SERVER_URL });

    await admin.connect();
    await admin.query(`CREATE DATABASE ${SCRATCH} TEMPLATE template0`);
    await admin.end();
  });

  afterAll(async () => {
    const admin = new Client({ connectionString: SERVER_URL });

    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${SCRATCH} WITH (FORCE)`);
    await admin.end();
  });

  it("builds an empty database once when two servers start together", async () => {
    const runs = await Promise.all([
      run({ DATABASE_URL: scratchUrl() }),
      run({ DATABASE_URL: scratchUrl() }),
    ]);

    for (const result of runs) {
      expect(result.output).toContain("database is up to date");
      expect(result.code).toBe(0);
    }

    const files = readdirSync(MIGRATIONS).filter((name) => {
      return name.endsWith(".sql");
    });

    const [applied] = await query<{ count: string }>(
      "SELECT count(*) FROM drizzle.__drizzle_migrations",
    );

    expect(Number(applied.count)).toBe(files.length);

    const tables = await query<{ table_name: string }>(
      "SELECT table_name FROM information_schema.tables WHERE table_schema = 'public'",
    );

    const names = tables.map((row) => {
      return row.table_name;
    });

    expect(names).toEqual(expect.arrayContaining(["users", "websites", "events"]));
  }, 60_000);

  it("changes nothing on a database that is already up to date", async () => {
    const result = await run({ DATABASE_URL: scratchUrl() });

    expect(result.code).toBe(0);

    const [applied] = await query<{ count: string }>(
      "SELECT count(*) FROM drizzle.__drizzle_migrations",
    );

    const files = readdirSync(MIGRATIONS).filter((name) => {
      return name.endsWith(".sql");
    });

    expect(Number(applied.count)).toBe(files.length);
  }, 30_000);

  it("stops with an error the operator can read when the database does not exist", async () => {
    const url = new URL(scratchUrl());

    url.pathname = `/${SCRATCH}_missing`;

    const result = await run({ DATABASE_URL: url.toString() });

    expect(result.code).toBe(1);
    expect(result.output).toContain("the server was not started");
    expect(result.output).toContain("does not exist");
  }, 30_000);
});

describe("migrate.mjs without a database", () => {
  it("refuses to start without DATABASE_URL", async () => {
    const result = await run({});

    expect(result.code).toBe(1);
    expect(result.output).toContain("DATABASE_URL is not set");
  }, 30_000);
});
