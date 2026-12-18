import { requireApiUser } from "~/features/api-keys/server/auth.server";
import { getUserWebsites } from "~/features/sites/server/queries.server";
import type { Route } from "./+types/v1.sites";

/** GET /api/v1/sites — the sites the key's owner has. */
export async function loader({ request }: Route.LoaderArgs) {
  const uid = await requireApiUser(request);
  const sites = await getUserWebsites(uid);

  return Response.json(
    {
      sites: sites.map((site) => {
        return { id: site.id, name: site.name, url: site.url, public: site.is_public };
      }),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
