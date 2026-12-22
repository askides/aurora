/**
 * reset-password.mjs is the only way back into an account whose password is
 * lost, so it runs here as the operator runs it: its own process, against a
 * real Postgres migrated by migrate.mjs.
 *
 * Like migrate.e2e.test.ts it uses a scratch database created beside the one
 * in DATABASE_URL (or AURORA_TEST_DATABASE_URL) and dropped afterwards, and it
 * skips when no Postgres is reachable.
 */
import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { compareSync } from "bcryptjs";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const HERE = dirname(fileURLToPath(import.meta.url));
const WEB = resolve(HERE, "../../../..");
const SCRIPT = resolve(HERE, "../reset-password.mjs");
const MIGRATE = resolve(HERE, "../migrate.mjs");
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
    `[reset-password.e2e] skipped: no Postgres at ${SERVER_URL || "<unset>"}. Start one with` +
      " `docker compose up -d --wait`, or set AURORA_TEST_DATABASE_URL.",
  );
}

const e2e = REACHABLE ? describe : describe.skip;

const SCRATCH = `aurora_reset_${randomBytes(4).toString("hex")}`;

function scratchUrl() {
  const url = new URL(SERVER_URL);

  url.pathname = `/${SCRATCH}`;

  return url.toString();
}

type Run = { code: number; output: string };

function run(script: string, args: string[]): Promise<Run> {
  return new Promise((done) => {
    execFile(
      process.execPath,
      [script, ...args],
      { env: { PATH: process.env.PATH ?? "", DATABASE_URL: scratchUrl() } },
      (error, stdout, stderr) => {
        const code = error && typeof error.code === "number" ? error.code : 0;

        done({ code, output: `${stdout}${stderr}` });
      },
    );
  });
}

async function query<Row extends Record<string, unknown>>(sql: string, values: unknown[] = []) {
  const client = new Client({ connectionString: scratchUrl() });

  await client.connect();

  try {
    const result = await client.query<Row>(sql, values);

    return result.rows;
  } finally {
    await client.end();
  }
}

type Account = { password: string; totp_secret: string | null; recovery_codes: string[] };

function account() {
  return query<Account>(
    "SELECT password, totp_secret, recovery_codes FROM users WHERE email = 'ada@example.com'",
  );
}

e2e("reset-password.mjs", () => {
  beforeAll(async () => {
    const admin = new Client({ connectionString: SERVER_URL });

    await admin.connect();
    await admin.query(`CREATE DATABASE ${SCRATCH} TEMPLATE template0`);
    await admin.end();

    const migrated = await run(MIGRATE, []);

    if (migrated.code !== 0) {
      throw new Error(migrated.output);
    }

    await query(
      `INSERT INTO users (id, firstname, lastname, email, password, totp_secret, totp_enabled_at, recovery_codes)
       VALUES ('u1', 'Ada', 'Owner', 'ada@example.com', 'old-hash', 'SECRET', now(), '{a,b}')`,
    );
  }, 60_000);

  afterAll(async () => {
    const admin = new Client({ connectionString: SERVER_URL });

    await admin.connect();
    await admin.query(`DROP DATABASE IF EXISTS ${SCRATCH} WITH (FORCE)`);
    await admin.end();
  });

  it("sets a new password, however the address is typed, and leaves two-factor on", async () => {
    const result = await run(SCRIPT, [" Ada@Example.com "]);

    expect(result.code).toBe(0);

    const printed = /New password for ada@example\.com: (?<password>\S+)/.exec(result.output);
    const [row] = await account();

    expect(printed?.groups?.password).toHaveLength(20);
    expect(compareSync(printed!.groups!.password, row.password)).toBe(true);
    expect(row.totp_secret).toBe("SECRET");
    expect(row.recovery_codes).toEqual(["a", "b"]);
  }, 30_000);

  it("turns two-factor off when asked to", async () => {
    const result = await run(SCRIPT, ["ada@example.com", "--disable-2fa"]);

    expect(result.code).toBe(0);
    expect(result.output).toContain("Two-factor sign-in is now off");

    const [row] = await account();

    expect(row.totp_secret).toBeNull();
    expect(row.recovery_codes).toEqual([]);
  }, 30_000);

  it("changes nothing for an address nobody has", async () => {
    const [before] = await account();
    const result = await run(SCRIPT, ["nobody@example.com"]);

    expect(result.code).toBe(1);
    expect(result.output).toContain("No account with the email nobody@example.com.");
    expect((await account())[0].password).toBe(before.password);
  }, 30_000);

  it("explains itself when called without an address", async () => {
    const result = await run(SCRIPT, []);

    expect(result.code).toBe(1);
    expect(result.output).toContain("usage:");
  }, 30_000);
});
