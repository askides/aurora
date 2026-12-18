import { apiError } from "~/features/api-keys/server/auth.server";
import { API_DIMENSIONS, apiDashboard, apiJson } from "~/features/api-keys/server/stats-api.server";
import type { Route } from "./+types/v2.breakdowns";

/**
 * GET /api/v2/sites/:id/breakdowns/:dimension: one panel of the dashboard, such
 * as `pages`, `referrers` or `countries`. `count` is in the panel's `unit`,
 * views or sessions.
 */
export async function loader({ request, params }: Route.LoaderArgs) {
  const dimension = API_DIMENSIONS[params.dimension];

  if (!dimension) {
    throw apiError(
      404,
      `No such breakdown. Use one of: ${Object.keys(API_DIMENSIONS).join(", ")}.`,
    );
  }

  const { head, data } = await apiDashboard(request, params.id, {
    parts: ["breakdowns"],
    dimensions: [dimension],
  });

  const panel = data.breakdowns[dimension];

  return apiJson({
    ...head,
    dimension: params.dimension,
    unit: panel.unit,
    rows: panel.rows.map((row) => {
      return {
        // A locale is shown by name; `value` is still the tag it was counted under.
        value: row.values?.[0] ?? row.element,
        ...(row.values ? { label: row.element } : {}),
        count: row.count,
        visitors: row.unique,
      };
    }),
  });
}
