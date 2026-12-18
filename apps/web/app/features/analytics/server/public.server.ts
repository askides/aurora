import { FILTER_KEYS } from "~/features/analytics/shared/filters";
import { clientKey } from "~/platform/client-ip.server";
import { RateLimiter } from "~/platform/rate-limit.server";
import { loadDashboard, type DashboardPayload } from "./loader.server";

/**
 * The public dashboard and the CSV export answer anyone for a public site, and
 * each answer is a full dashboard render. A reader clicking through filters
 * makes a few requests a minute; sixty at once and one a second after that
 * leaves room for that and stops a loop.
 *
 * Keyed by client address, like the ingest and sign-in limiters.
 */
export const publicLimiter = new RateLimiter({ ratePerMinute: 60, burst: 60 });

/** Throws a 429 when this client has asked for too many dashboards. */
export function limitPublicReads(request: Request) {
  const limit = publicLimiter.take(clientKey(request.headers));

  if (!limit.allowed) {
    throw new Response("Too many requests. Wait a moment and try again.", {
      status: 429,
      headers: { "Retry-After": String(Math.ceil(limit.retryAfterMs / 1000)) },
    });
  }
}

/** How long a public site's figures are served again before they are recomputed. */
export const PUBLIC_CACHE_MS = 30_000;

const MAX_ENTRIES = 500;

/** Every parameter loadDashboard reads. Anything else cannot change its answer. */
const DASHBOARD_PARAMS = ["range", "from", "to", "tz", "metric", "compare", ...FILTER_KEYS];

type Entry = { at: number; payload: Promise<DashboardPayload> };

const cache = new Map<string, Entry>();

/** The view a URL asks for, with its parameters in one order. */
function viewKey(wid: string, url: URL) {
  const params = new URLSearchParams();

  for (const name of DASHBOARD_PARAMS) {
    for (const value of url.searchParams.getAll(name)) {
      params.append(name, value);
    }
  }

  return `${wid}?${params.toString()}`;
}

/**
 * loadDashboard for a public site, computed at most once per view every
 * PUBLIC_CACHE_MS.
 *
 * The promise is what is kept, so requests for the same view that arrive
 * together share one render. A render that fails is forgotten at once, so a bad
 * query string or a database error is never served twice.
 *
 * Only for sites marked public: their figures are the same for every reader.
 * The caller checks access first, on every request.
 */
export function loadPublicDashboard(wid: string, url: URL, now = Date.now()) {
  const key = viewKey(wid, url);
  const cached = cache.get(key);

  if (cached && now - cached.at < PUBLIC_CACHE_MS) {
    return cached.payload;
  }

  // Deleted before it is set, so the Map stays in the order views were
  // computed and the first key is always the oldest.
  cache.delete(key);

  const payload = loadDashboard(wid, url);
  const entry = { at: now, payload };

  cache.set(key, entry);

  payload.catch(() => {
    if (cache.get(key) === entry) {
      cache.delete(key);
    }
  });

  while (cache.size > MAX_ENTRIES) {
    const oldest = cache.keys().next();

    if (oldest.done) {
      break;
    }

    cache.delete(oldest.value);
  }

  return payload;
}

/** Forgets every cached view. For tests. */
export function clearPublicDashboards() {
  cache.clear();
}
