import { createHmac } from "node:crypto";
import { clientIp } from "~/platform/client-ip.server";

/**
 * Thirty minutes of inactivity ends a session. The old client-side timer used
 * fifteen, which split a single reading session in two whenever someone left a
 * tab to make coffee, and inflated both the session count and the bounce rate.
 */
export const SESSION_WINDOW_MS = 30 * 60_000;

/**
 * The salt is the whole privacy claim: with it a visitor id can be recomputed
 * from an IP and a user agent, without it the ids are one-way. A deployment
 * that booted with this literal in production would be pseudonymising with a
 * value published on GitHub, so production refuses to start without its own.
 * Dev and test still boot with no configuration at all.
 */
const DEV_SALT = "aurora-development-salt";

function resolveSalt() {
  const configured = process.env.AURORA_SALT?.trim();

  if (configured) {
    return configured;
  }

  if (process.env.NODE_ENV === "production") {
    throw new Error(
      "AURORA_SALT is required in production: without it visitor ids would be derivable by anyone.",
    );
  }

  return DEV_SALT;
}

const salt = resolveSalt();

/**
 * A daily pseudonym, not a device id: the UTC date is part of the message, so
 * every id rotates at midnight and yesterday's cannot be correlated with
 * today's. That rotation is what makes the identifier consent-free, and it is
 * also the dashboard's definition of a unique visitor — "first seen today".
 *
 * Scoped by website so the same reader on two sites hosted by the same instance
 * is two unrelated visitors. 22 base64url characters is 132 bits, which is far
 * past collision range for a day of one site's traffic and shorter than the
 * full digest the index would otherwise carry.
 */
export function visitorId(headers: Headers, websiteId: string, at: Date = new Date()): string {
  const message = [
    at.toISOString().slice(0, 10),
    websiteId,
    clientIp(headers),
    headers.get("user-agent") ?? "",
  ].join(":");

  return createHmac("sha256", salt).update(message).digest("base64url").slice(0, 22);
}
