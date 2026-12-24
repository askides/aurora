/**
 * Gives an account a new password, for someone who is locked out.
 *
 * Aurora sends no mail, so there is no "forgot password" link: whoever runs the
 * instance resets it from the server and passes the new password on.
 *
 *   node app/platform/db/reset-password.mjs you@example.com
 *   node app/platform/db/reset-password.mjs you@example.com --disable-2fa
 *
 * In Docker: `docker compose exec aurora node app/platform/db/reset-password.mjs …`
 *
 * The password is generated here and printed once, so it never sits in a shell
 * history. Changing it signs the account out everywhere, as it does from the
 * Account page. Two-factor sign-in stays on unless `--disable-2fa` is given,
 * for a lost phone with no recovery codes left.
 *
 * Plain JavaScript on the runtime dependencies only, like migrate.mjs, so it
 * runs inside the production image.
 */
import { randomBytes } from "node:crypto";
import { hashSync } from "bcryptjs";
import { Client } from "pg";

const USAGE = "usage: node app/platform/db/reset-password.mjs <email> [--disable-2fa]";

async function main() {
  const args = process.argv.slice(2);
  const disableTwoFactor = args.includes("--disable-2fa");

  const emails = args.filter((arg) => {
    return !arg.startsWith("--");
  });

  if (emails.length !== 1 || args.length > (disableTwoFactor ? 2 : 1)) {
    throw new Error(USAGE);
  }

  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL is not set");
  }

  // Sign-up and sign-in both lowercase the address, so the stored one is too.
  const email = emails[0].trim().toLowerCase();
  const password = randomBytes(15).toString("base64url");
  // The same cost hash.server.ts uses.
  const hashed = hashSync(password, 10);
  const client = new Client({ connectionString: process.env.DATABASE_URL });

  await client.connect();

  try {
    const result = await client.query(
      disableTwoFactor
        ? `UPDATE users
              SET password = $2, updated_at = now(), totp_secret = NULL,
                  totp_enabled_at = NULL, totp_last_step = NULL, recovery_codes = '{}'
            WHERE email = $1`
        : "UPDATE users SET password = $2, updated_at = now() WHERE email = $1",
      [email, hashed],
    );

    if (result.rowCount !== 1) {
      throw new Error(`No account with the email ${email}.`);
    }
  } finally {
    await client.end();
  }

  console.log(`New password for ${email}: ${password}`);

  if (disableTwoFactor) {
    console.log("Two-factor sign-in is now off for this account.");
  }

  console.log("Sign in with it, then choose your own on the Account page.");
}

try {
  await main();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
