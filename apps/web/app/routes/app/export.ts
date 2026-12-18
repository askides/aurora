import { csvResponse } from "~/features/analytics/server/export.server";
import { loadDashboard } from "~/features/analytics/server/loader.server";
import { requireWebsiteAccess } from "~/features/sites/server/access.server";
import type { Route } from "./+types/export";

/**
 * The dashboard as a CSV download, for exactly the view in the query string:
 * range, timezone, chart metric and filters. For the site's owner and members;
 * a shared site's visitors download theirs through the share link.
 */
export async function loader({ request, params }: Route.LoaderArgs) {
  const website = await requireWebsiteAccess(request, params.id);

  return csvResponse(website.name, await loadDashboard(params.id, new URL(request.url)));
}
