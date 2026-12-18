import { dashboardCsv } from "~/features/analytics/server/export.server";
import { loadDashboard } from "~/features/analytics/server/loader.server";
import { limitPublicReads, loadPublicDashboard } from "~/features/analytics/server/public.server";
import { requireWebsiteAccess } from "~/features/sites/server/access.server";
import type { Route } from "./+types/export";

/**
 * The dashboard as a CSV download, for exactly the view in the query string:
 * range, timezone, chart metric and filters.
 *
 * Readable wherever the dashboard is: by the owner, and by anyone when the site
 * is public, since it holds nothing the public page does not already show.
 */
export async function loader({ request, params }: Route.LoaderArgs) {
  limitPublicReads(request);

  const website = await requireWebsiteAccess(request, params.id);
  const url = new URL(request.url);

  const data = await (website.is_public
    ? loadPublicDashboard(params.id, url)
    : loadDashboard(params.id, url));

  const day = new Date(data.to).toISOString().slice(0, 10);

  const slug =
    website.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "site";

  return new Response(dashboardCsv(data), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="aurora-${slug}-${day}.csv"`,
      // A filtered view of someone's traffic; never worth a shared cache.
      "Cache-Control": "private, no-store",
    },
  });
}
