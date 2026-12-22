import { loadDashboard } from "~/features/analytics/server/loader.server";
import {
  apiError,
  requireApiUser,
  requireApiWebsite,
} from "~/features/api-keys/server/auth.server";
import type { Route } from "./+types/v1.stats";

/**
 * GET /api/v1/sites/:id/stats — everything the dashboard shows, as JSON.
 *
 * Takes exactly the dashboard's query parameters (`range` or `from`/`to` in
 * epoch ms, `tz`, `metric`, `compare=previous` and any filter such as
 * `country=IT`), because it is computed by the same loader: a dashboard URL's
 * query string can be pasted onto this one and returns the numbers on screen.
 */
export async function loader({ request, params }: Route.LoaderArgs) {
  const uid = await requireApiUser(request);
  const website = await requireApiWebsite(uid, params.id);

  let data: Awaited<ReturnType<typeof loadDashboard>>;

  try {
    data = await loadDashboard(website.id, new URL(request.url));
  } catch (error) {
    // The loader answers a bad range or zone with a plain-text 400; the API
    // answers in JSON like everything else it says.
    if (error instanceof Response) {
      throw apiError(error.status, await error.text());
    }

    throw error;
  }

  return Response.json(
    {
      site: { id: website.id, name: website.name },
      window: { from: data.from, to: data.to, tz: data.tz, unit: data.unit, range: data.range },
      filters: data.filters,
      stats: data.stats,
      previous_stats: data.previousStats,
      series: { metric: data.metric, points: data.series },
      breakdowns: data.breakdowns,
      goals: data.events,
      properties: data.properties,
      funnels: data.funnels,
      annotations: data.annotations,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
