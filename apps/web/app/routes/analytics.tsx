import { ArrowUpRightIcon, CopyIcon, Settings2Icon } from "lucide-react";
import { Link } from "react-router";
import { toast } from "sonner";
import { AnalyticsDashboard } from "~/modules/analytics/components/dashboard";
import { loadDashboard } from "~/modules/analytics/loader.server";
import { savedAction } from "~/modules/analytics/saved-actions.server";
import { getSegments } from "~/modules/analytics/saved.server";
import { requireUser } from "~/modules/auth/session.server";
import { requireWebsiteRole } from "~/modules/auth/website-access.server";
import { canAct } from "~/modules/teams/roles";
import {
  Page,
  PageActions,
  PageDescription,
  PageHeader,
  PageHeading,
  PageTitle,
} from "~/shared/components/page-header";
import { Button } from "~/shared/ui/button";
import type { Route } from "./+types/analytics";

export const meta = () => {
  return [{ title: "Dashboard — Aurora" }];
};

export async function loader({ request, params }: Route.LoaderArgs) {
  const user = await requireUser(request);
  const { website, role } = await requireWebsiteRole(user.id, params.id, "viewer");

  // The access check already loaded the row, so naming the site in the header
  // costs nothing extra.
  const [dashboard, segments] = await Promise.all([
    loadDashboard(params.id, new URL(request.url)),
    getSegments(website.id),
  ]);

  return { ...dashboard, website, segments, canEdit: canAct(role, "admin") };
}

/** Segments and annotations, saved from the dashboard by their own fetchers. */
export async function action({ request, params }: Route.ActionArgs) {
  const user = await requireUser(request);
  const { website } = await requireWebsiteRole(user.id, params.id, "admin");
  const result = await savedAction(website.id, await request.formData());

  if (!result) {
    throw new Response("Unknown intent", { status: 400 });
  }

  return result;
}

/**
 * The URL column is a free string (see websiteSchema), so a site stored as
 * "example.com" would otherwise resolve against the dashboard's own origin.
 */
function siteHref(url: string) {
  return /^https?:\/\//i.test(url) ? url : `https://${url}`;
}

export default function Analytics({ loaderData }: Route.ComponentProps) {
  const { website } = loaderData;

  async function copyPublicLink() {
    // Read off window inside the handler: the origin is unknowable during SSR,
    // and this only ever runs after a click.
    const link = `${window.location.origin}/websites/${website.id}/s/analytics`;

    try {
      await navigator.clipboard.writeText(link);

      toast.success("Public link copied");
    } catch {
      // Clipboard writes are refused outside secure contexts, which self-hosted
      // installs served over plain HTTP hit routinely.
      toast.error("Clipboard blocked. Copy the link from Settings instead.");
    }
  }

  return (
    <Page>
      <PageHeader>
        <PageHeading>
          <PageTitle>{website.name}</PageTitle>
          <PageDescription>
            <a
              href={siteHref(website.url)}
              target="_blank"
              rel="noreferrer noopener"
              className="inline-flex items-center gap-1 hover:underline"
            >
              {website.url}
              <ArrowUpRightIcon className="size-3" />
            </a>
          </PageDescription>
        </PageHeading>

        <PageActions>
          {loaderData.canEdit && (
            <Button variant="outline" render={<Link to={`/websites/${website.id}/edit`} />}>
              <Settings2Icon />
              Settings
            </Button>
          )}

          {website.is_public && (
            <Button variant="outline" onClick={copyPublicLink}>
              <CopyIcon />
              Copy public link
            </Button>
          )}
        </PageActions>
      </PageHeader>

      <AnalyticsDashboard
        data={loaderData}
        exportPath={`/websites/${website.id}/export.csv`}
        segments={loaderData.segments}
        editable={loaderData.canEdit}
      />
    </Page>
  );
}
