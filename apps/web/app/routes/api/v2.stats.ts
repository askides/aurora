import { apiDashboard, apiJson, apiStatistics } from "~/features/api-keys/server/stats-api.server";
import type { Route } from "./+types/v2.stats";

/** GET /api/v2/sites/:id/stats: the headline figures, and the same for the window before. */
export async function loader({ request, params }: Route.LoaderArgs) {
  const { head, data } = await apiDashboard(request, params.id, { parts: ["stats"] });

  return apiJson({
    ...head,
    stats: apiStatistics(data.stats),
    previous: apiStatistics(data.previousStats),
  });
}
