import { apiDashboard, apiJson } from "~/features/api-keys/server/stats-api.server";
import type { Route } from "./+types/v2.timeseries";

/**
 * GET /api/v2/sites/:id/timeseries: the chart, one point per hour or day.
 * `metric` is pageviews, visitors or sessions; `compare=previous` adds the
 * window before to every point.
 */
export async function loader({ request, params }: Route.LoaderArgs) {
  const { head, data } = await apiDashboard(request, params.id, { parts: ["series"] });

  return apiJson({
    ...head,
    metric: data.metric,
    unit: data.unit,
    points: data.series.map((point) => {
      return {
        at: point.timeseries,
        value: point.count,
        ...("previous" in point && point.previous !== undefined
          ? { previous: point.previous }
          : {}),
      };
    }),
  });
}
