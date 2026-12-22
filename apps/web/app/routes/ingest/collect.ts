import {
  corsJson,
  corsNoContent,
  originAllowed,
  preflight,
  serverError,
} from "~/features/ingest/server/cors.server";
import { ipExcluded, pathExcluded } from "~/features/ingest/server/exclusions.server";
import { collectSchema, readPayload } from "~/features/ingest/server/payload.server";
import { correctPath, recordEvent } from "~/features/ingest/server/record.server";
import { isBot } from "~/features/ingest/server/ua.server";
import { getWebsite } from "~/features/sites/server/queries.server";
import { clientIp, clientKey } from "~/platform/client-ip.server";
import { isUniqueViolation } from "~/platform/pg-errors.server";
import { rateLimit } from "~/platform/rate-limit.server";
import type { Route } from "./+types/collect";

export async function loader({ request }: Route.LoaderArgs) {
  const origin = request.headers.get("origin");

  // React Router dispatches by method and only POST/PUT/PATCH/DELETE reach an
  // action, so every preflight this route ever answers arrives here.
  if (request.method === "OPTIONS") {
    return preflight(origin);
  }

  return corsJson({ message: "Method not allowed" }, 405, origin);
}

export async function action({ request }: Route.ActionArgs) {
  const origin = request.headers.get("origin");

  if (request.method !== "POST") {
    return corsJson({ message: "Method not allowed" }, 405, origin);
  }

  // Answered before the body is even read. At the volume a well-indexed site
  // attracts, this is the difference between a traffic chart and a crawl log,
  // and there is nothing in the payload worth spending a parse on first.
  if (isBot(request.headers.get("user-agent"))) {
    return corsNoContent(origin);
  }

  /**
   * A page nobody has looked at yet is not a pageview, and the server has to be
   * able to say so on its own.
   *
   * The shipped tracker already refuses to send while `document.prerendering` is
   * true, so in a matched pair no beacon arrives from a prerender at all — but
   * that is the client half of the rule, and it is the half that goes stale. A
   * tracker.js cached before that check existed, a hand-rolled integration, or a
   * non-Chromium speculative fetch all reach this route with a real pageview to
   * write and nothing here to stop them.
   *
   * `Sec-Purpose` is the header the browser sets on every request a
   * prerendering document makes, `prefetch;prerender` for a prerender and
   * `prefetch` for a plain prefetch. Only the prerender half is matched: a
   * prefetch retrieves a document without running its scripts, so it cannot
   * produce a beacon in the first place, and matching it would only add a way
   * to lose a real one. The `Sec-` prefix makes it a forbidden header name, so
   * script cannot set or clear it — this is one of the few claims a browser
   * makes that an unauthenticated caller genuinely cannot forge.
   */
  if (request.headers.get("sec-purpose")?.includes("prerender")) {
    return corsNoContent(origin);
  }

  /**
   * Before the body and before the website lookup: the limiter is what keeps a
   * flood off the database, which it cannot do from behind a query, and what
   * bounds the bytes a single caller can make this process buffer.
   *
   * The key is `clientKey()` and nothing out of the payload. It used to be
   * `${ip}:${wid}`, with `wid` taken from the unvalidated body — so a caller
   * who changed one character got a brand-new full bucket, and 1000 requests
   * from one address produced 1000 buckets, 1000 database queries and zero
   * 429s.
   */
  const limit = rateLimit(clientKey(request.headers));

  if (!limit.allowed) {
    const response = corsJson({ message: "Too many requests" }, 429, origin);

    response.headers.set("Retry-After", String(Math.ceil(limit.retryAfterMs / 1000)));

    return response;
  }

  const body = await readPayload(request);

  if (!body) {
    return corsJson({ message: "Invalid payload" }, 422, origin);
  }

  const parsed = collectSchema.safeParse(body.payload);

  if (!parsed.success) {
    return corsJson({ message: parsed.error.issues[0].message }, 422, origin);
  }

  const payload = parsed.data;
  const website = await getWebsite(payload.wid);

  if (!website) {
    return corsJson({ message: "Not found" }, 404, origin);
  }

  if (origin && !originAllowed(origin, website.url)) {
    return corsJson({ message: "Forbidden" }, 403, origin);
  }

  // The owner asked not to count this: answered like a crawler, with nothing
  // written and nothing to tell the page apart from a recorded hit.
  if (
    ipExcluded(clientIp(request.headers), website.excluded_ips) ||
    pathExcluded(payload.path, website.excluded_paths)
  ) {
    return corsNoContent(origin);
  }

  const isPageview = payload.type === "pageview";

  if (isPageview && payload.corrects) {
    try {
      await correctPath(website, payload);
    } catch (error) {
      return serverError(error, origin);
    }

    return corsNoContent(origin);
  }

  try {
    await recordEvent(website, payload, request.headers);
  } catch (error) {
    /**
     * A replayed beacon for a view already recorded is a duplicate, not a
     * failure. The token comes from an unauthenticated client that retries on
     * unload paths it cannot observe, so the honest answer is the same 204 the
     * first delivery got — a 500 would only teach it to retry harder.
     */
    if (!isUniqueViolation(error)) {
      return serverError(error, origin);
    }
  }

  return corsNoContent(origin);
}
