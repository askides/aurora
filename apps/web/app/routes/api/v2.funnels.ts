import { apiDashboard, apiJson } from "~/features/api-keys/server/stats-api.server";
import type { Route } from "./+types/v2.funnels";

/** GET /api/v2/sites/:id/funnels: each funnel's steps and how many visits reached them. */
export async function loader({ request, params }: Route.LoaderArgs) {
  const { head, data } = await apiDashboard(request, params.id, { parts: ["funnels"] });

  return apiJson({
    ...head,
    funnels: data.funnels.map((funnel) => {
      return {
        id: funnel.id,
        name: funnel.name,
        steps: funnel.steps.map((step, index) => {
          return {
            kind: step.kind,
            value: step.value,
            sessions: funnel.counts[index]?.sessions ?? 0,
            visitors: funnel.counts[index]?.visitors ?? 0,
          };
        }),
      };
    }),
  });
}
