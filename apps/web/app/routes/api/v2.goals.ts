import { apiDashboard, apiJson } from "~/features/api-keys/server/stats-api.server";
import type { Route } from "./+types/v2.goals";

/**
 * GET /api/v2/sites/:id/goals: the custom events the site sends, with what
 * each earned per currency, and the properties they carried.
 */
export async function loader({ request, params }: Route.LoaderArgs) {
  const { head, data } = await apiDashboard(request, params.id, { parts: ["goals"] });

  return apiJson({
    ...head,
    goals: data.events.map((goal) => {
      return {
        name: goal.name,
        count: goal.count,
        visitors: goal.unique,
        revenue: goal.revenue,
      };
    }),
    properties: data.properties.map((property) => {
      return {
        key: property.key,
        rows: property.rows.map((row) => {
          return { value: row.element, count: row.count, visitors: row.unique };
        }),
      };
    }),
  });
}
