import { data } from "react-router";
import { RateLimiter } from "~/modules/ingest/ratelimit.server";
import { clientKey } from "~/modules/ingest/visitor.server";

/**
 * Sign-in and sign-up attempts per client.
 *
 * Without a limit, anyone could guess passwords as fast as the server answers,
 * and every guess also holds the event loop for a full bcrypt comparison. Ten
 * attempts at once and five a minute after that is more than a person typing
 * ever needs.
 *
 * Keyed by client address, the same key the ingest limiter uses, and never by
 * the email typed: a per-account limit would let anyone lock a user out of
 * their own instance by failing on purpose. How far the address can be trusted
 * depends on AURORA_IP_HEADER, as it does for ingest.
 */
export const authLimiter = new RateLimiter({ ratePerMinute: 5, burst: 10 });

/** A 429 to return from the action, or null when the attempt may go ahead. */
export function limitAuthAttempts(request: Request) {
  const limit = authLimiter.take(clientKey(request.headers));

  if (limit.allowed) {
    return null;
  }

  return data(
    { error: "Too many attempts. Wait a minute and try again." },
    {
      status: 429,
      headers: { "Retry-After": String(Math.ceil(limit.retryAfterMs / 1000)) },
    },
  );
}
