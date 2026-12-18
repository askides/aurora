import { csvResponse } from "~/features/analytics/server/export.server";
import { limitPublicReads, loadPublicDashboard } from "~/features/analytics/server/public.server";
import { requireSharedWebsite } from "~/features/sites/server/access.server";
import type { Route } from "./+types/export.public";

/**
 * A shared dashboard as a CSV download. It holds nothing the public page does
 * not already show, so whoever has the share link can have it.
 */
export async function loader({ request, params }: Route.LoaderArgs) {
  limitPublicReads(request);

  const website = await requireSharedWebsite(params.token);

  return csvResponse(website.name, await loadPublicDashboard(website.id, new URL(request.url)));
}
