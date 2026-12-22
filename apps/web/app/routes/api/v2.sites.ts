import { requireApiUser } from "~/features/api-keys/server/auth.server";
import { apiJson } from "~/features/api-keys/server/stats-api.server";
import { getUserWebsites } from "~/features/sites/server/queries.server";
import type { Route } from "./+types/v2.sites";

/** GET /api/v2/sites: the sites the key's owner has, and the ones shared with them. */
export async function loader({ request }: Route.LoaderArgs) {
  const uid = await requireApiUser(request);
  const sites = await getUserWebsites(uid);

  return apiJson({
    sites: sites.map((site) => {
      return { id: site.id, name: site.name, url: site.url, public: site.is_public };
    }),
  });
}
