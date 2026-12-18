import { createHash } from "node:crypto";
import { isIP } from "node:net";

/**
 * Which header carries the client's address.
 *
 * Every forwarding header is client-supplied until some hop overwrites it, so
 * "which one do I believe" is a fact about the topology in front of this
 * process and cannot be guessed from the request. The deployment names its
 * trusted hop here, `AURORA_IP_HEADER=cf-connecting-ip`, and nothing else is
 * consulted. `none` says there is no proxy in front, and no header is believed.
 */
const CONFIGURED_HEADER = process.env.AURORA_IP_HEADER?.trim().toLowerCase();

/** `AURORA_IP_HEADER=none`: nothing in front of this process sets a header to trust. */
const NO_PROXY = "none";

/**
 * Required in production, because guessing is forgeable.
 *
 * With nothing in front of this process, a caller who knows only the public
 * site id can put any address in `cf-connecting-ip`, `x-real-ip` or
 * `x-forwarded-for` and get it believed: a fresh `visitor_id` and a fresh rate
 * bucket per value, which inflates visitors, sessions and bounce rate at will
 * and takes the limiter out of the picture. Believing no header by default
 * would instead collapse every proxied install into one visitor a day. Neither
 * is a safe default, so there is none: the operator says which it is, and the
 * process refuses to start until they do, like it does for `AURORA_SALT`.
 */
if (!CONFIGURED_HEADER && process.env.NODE_ENV === "production") {
  throw new Error(
    "AURORA_IP_HEADER is required in production. Set it to the header your proxy overwrites with the visitor's address (cf-connecting-ip, x-real-ip or x-forwarded-for), or to none when nothing is in front of Aurora.",
  );
}

/**
 * The guess outside production, so development and tests need no setup.
 *
 * `cf-connecting-ip` and `x-real-ip` first, and X-Forwarded-For last, which is
 * the opposite of the obvious order and the point of it: the first two are
 * single-address headers an edge *overwrites*, while Cloudflare and nginx's
 * `$proxy_add_x_forwarded_for` both *append* to whatever XFF the client sent.
 * Reaching XFF first means a caller who sends their own shadows the one header
 * that could have been trusted.
 */
const FALLBACK_HEADERS = ["cf-connecting-ip", "x-real-ip", "x-forwarded-for"];

/**
 * The *rightmost* entry, not the leftmost.
 *
 * A proxy appends the address it saw itself, so the last element is the only
 * one this process has any evidence for; the front of the list is whatever the
 * caller typed. Single-hop — one nginx, one Cloudflare — makes that last entry
 * the real client, and behind two appending hops it degrades to the inner
 * proxy's address rather than to an attacker's choice. That is what
 * AURORA_IP_HEADER exists to fix.
 *
 * Then parsed as an IP and dropped if it is not one: this value is an HMAC
 * input and a rate-limit key, and neither may be an arbitrary-length string a
 * caller picked.
 */
function trustedHop(value: string | null): string {
  const last = value?.split(",").at(-1)?.trim() ?? "";

  return isIP(last) ? last : "";
}

/**
 * The address has exactly two legitimate uses — HMAC input below and the rate
 * limit key — and it is never persisted, never logged and never in a response.
 * Separate from visitorId only so those two rules can be tested.
 *
 * Empty rather than null when nothing forwards it: a deployment with no proxy
 * still gets one stable id per user agent, instead of a fresh visitor per
 * request.
 */
export function clientIp(headers: Headers): string {
  if (CONFIGURED_HEADER === NO_PROXY) {
    return "";
  }

  if (CONFIGURED_HEADER) {
    return trustedHop(headers.get(CONFIGURED_HEADER));
  }

  for (const header of FALLBACK_HEADERS) {
    const hop = trustedHop(headers.get(header));

    if (hop) {
      return hop;
    }
  }

  return "";
}

/**
 * Who the rate limiter is counting.
 *
 * The address when there is one. When there is not — no proxy in front, which
 * is a supported deployment — the alternative to *some* key is one bucket for
 * the whole process, and an attacker who drains it takes every site's ingest
 * down with it. The user agent is the only other thing the request carries that
 * a caller does not pick per-request for free, so it stands in: the blackout
 * radius shrinks from "every visitor" to "every visitor on this browser build",
 * which is the same granularity `visitorId` already degrades to.
 *
 * Hashed and truncated because the raw header is up to ~16KB and the key is
 * held in a Map for two minutes.
 */
export function clientKey(headers: Headers): string {
  const ip = clientIp(headers);

  if (ip) {
    return ip;
  }

  return `ua:${createHash("sha256")
    .update(headers.get("user-agent") ?? "")
    .digest("base64url")
    .slice(0, 16)}`;
}
