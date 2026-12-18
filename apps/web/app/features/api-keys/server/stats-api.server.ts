import {
  loadDashboard,
  type DashboardParts,
  type DashboardPayload,
} from "~/features/analytics/server/loader.server";
import type { Breakdowns, Statistics } from "~/features/analytics/shared/types";
import { apiError, requireApiUser, requireApiWebsite } from "./auth.server";

/** Every answer is for one caller's key and one moment; nothing may keep it. */
const HEADERS = { "Cache-Control": "no-store" };

export function apiJson(body: unknown) {
  return Response.json(body, { headers: HEADERS });
}

/**
 * The part of a site's dashboard one endpoint shows, for the key in the request.
 *
 * Every endpoint takes the dashboard's own query parameters (`range` or
 * `from`/`to`, `tz`, `metric`, `compare=previous` and any filter such as
 * `country=IT`), because the same loader computes it: the numbers are the ones
 * on screen. `only` keeps an endpoint from paying for the parts it leaves out.
 */
export async function apiDashboard(
  request: Request,
  siteId: string | undefined,
  only: DashboardParts,
) {
  const uid = await requireApiUser(request);
  const website = await requireApiWebsite(uid, siteId);

  let data: DashboardPayload;

  try {
    data = await loadDashboard(website.id, new URL(request.url), only);
  } catch (error) {
    // The loader answers a bad range or zone in plain text; the API answers in
    // JSON like everything else it says.
    if (error instanceof Response) {
      throw apiError(error.status, (await error.text()) || error.statusText);
    }

    throw error;
  }

  return {
    data,
    /** What every answer opens with: which site, which window, which filters. */
    head: {
      site: { id: website.id, name: website.name },
      window: {
        from: new Date(data.from).toISOString(),
        to: new Date(data.to).toISOString(),
        tz: data.tz,
        range: data.range,
      },
      filters: data.filters,
    },
  };
}

/** The headline figures under the names the dashboard shows them by. */
export function apiStatistics(stats: Statistics) {
  return {
    pageviews: stats.visits,
    visitors: stats.uniqueVisits,
    sessions: stats.sessions,
    bounces: stats.bounces,
    /** Bounces over sessions, 0 to 1, or null with no sessions to divide by. */
    bounce_rate: stats.sessions > 0 ? stats.bounces / stats.sessions : null,
    /** Per session, in milliseconds; null when no page in the window was timed. */
    avg_duration_ms: stats.avgDuration,
    /** 0 to 1; null when no page in the window reported a scroll depth. */
    avg_scroll: stats.avgScroll,
  };
}

/** The `:dimension` of `/breakdowns/:dimension`, and the panel each one reads. */
export const API_DIMENSIONS: Record<string, keyof Breakdowns> = {
  pages: "pages",
  "entry-pages": "entryPages",
  "exit-pages": "exitPages",
  referrers: "referrers",
  channels: "channels",
  browsers: "browsers",
  os: "os",
  devices: "devices",
  countries: "countries",
  locales: "locales",
  "utm-sources": "utmSources",
  "utm-mediums": "utmMediums",
  "utm-campaigns": "utmCampaigns",
  "utm-terms": "utmTerms",
  "utm-contents": "utmContents",
};
