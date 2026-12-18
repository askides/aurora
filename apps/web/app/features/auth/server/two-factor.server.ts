import { and, eq, isNull, sql } from "drizzle-orm";
import QRCode from "qrcode";
import { db } from "~/platform/db/client.server";
import { users, type User } from "~/platform/db/schema";
import {
  hashRecoveryCode,
  matchStep,
  newRecoveryCodes,
  newSecret,
  otpauthUri,
} from "./totp.server";

export function twoFactorEnabled(user: Pick<User, "totp_enabled_at">) {
  return user.totp_enabled_at !== null;
}

/**
 * Starts enrolling: a fresh secret, not yet in force, and the QR code that
 * carries it to an authenticator app. Starting again replaces it.
 */
export async function startEnrollment(user: Pick<User, "id" | "email">) {
  const secret = newSecret();

  await db
    .update(users)
    .set({ totp_secret: secret, totp_last_step: null })
    .where(and(eq(users.id, user.id), isNull(users.totp_enabled_at)));

  return enrollment(secret, user.email);
}

export async function enrollment(secret: string, email: string) {
  const uri = otpauthUri(secret, email);

  return { secret, qr: await QRCode.toString(uri, { type: "svg", margin: 1 }) };
}

/**
 * Accepts a code for `user`, or a recovery code when `allowRecovery`. A TOTP
 * step is recorded so it cannot be used twice; a recovery code is removed in
 * the same statement that checks it, so it works once even under a race.
 */
export async function verifySecondFactor(
  user: Pick<User, "id" | "totp_secret" | "totp_last_step">,
  code: string,
  { allowRecovery }: { allowRecovery: boolean },
) {
  if (!user.totp_secret) {
    return false;
  }

  const step = matchStep(user.totp_secret, code, Date.now(), user.totp_last_step);

  if (step !== null) {
    const [taken] = await db
      .update(users)
      .set({ totp_last_step: step })
      .where(and(eq(users.id, user.id), sql`coalesce(${users.totp_last_step}, -1) < ${step}`))
      .returning({ id: users.id });

    return Boolean(taken);
  }

  if (!allowRecovery) {
    return false;
  }

  const hash = hashRecoveryCode(code);

  const [used] = await db
    .update(users)
    .set({ recovery_codes: sql`array_remove(${users.recovery_codes}, ${hash})` })
    .where(and(eq(users.id, user.id), sql`${hash} = any(${users.recovery_codes})`))
    .returning({ id: users.id });

  return Boolean(used);
}

/** Turns 2FA on and returns the recovery codes, which are shown once. */
export async function enable(userId: string) {
  const codes = newRecoveryCodes();

  await db
    .update(users)
    .set({ totp_enabled_at: new Date(), recovery_codes: codes.map(hashRecoveryCode) })
    .where(eq(users.id, userId));

  return codes;
}

export async function disable(userId: string) {
  await db
    .update(users)
    .set({ totp_secret: null, totp_enabled_at: null, totp_last_step: null, recovery_codes: [] })
    .where(eq(users.id, userId));
}
