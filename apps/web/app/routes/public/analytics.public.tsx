import { ArrowUpRightIcon } from "lucide-react";
import { useEffect } from "react";
import { loadDashboard } from "~/features/analytics/server/loader.server";
import { limitPublicReads, loadPublicDashboard } from "~/features/analytics/server/public.server";
import { AnalyticsDashboard } from "~/features/analytics/ui/dashboard";
import { requireWebsiteAccess } from "~/features/sites/server/access.server";
import { embedOptions } from "~/features/sites/shared/embed";
import { PublicShell } from "~/shell/public-shell";
import {
  Page,
  PageDescription,
  PageHeader,
  PageHeading,
  PageTitle,
} from "~/ui/components/page-header";
import { cn } from "~/ui/lib/utils";
import type { Route } from "./+types/analytics.public";

export const meta = () => {
  return [{ title: "Dashboard — Aurora" }];
};

/**
 * A shared dashboard is read-only and meant to be shown to others, so it can be
 * embedded in another site's page. Everything else the app sends is kept.
 */
export const headers: Route.HeadersFunction = ({ parentHeaders }) => {
  const embeddable = new Headers(parentHeaders);

  embeddable.delete("Content-Security-Policy");
  embeddable.delete("X-Frame-Options");

  return embeddable;
};

/**
 * Public read-only dashboard. requireWebsiteAccess allows anonymous access only
 * when the website is flagged public, so the route needs no isPublic prop
 * threading — the check happens before anything renders.
 */
export async function loader({ request, params }: Route.LoaderArgs) {
  limitPublicReads(request);

  const website = await requireWebsiteAccess(request, params.id);
  const url = new URL(request.url);

  // A private site opened here by a member is theirs alone, and is not kept.
  const dashboard = website.is_public
    ? loadPublicDashboard(params.id, url)
    : loadDashboard(params.id, url);

  return {
    ...(await dashboard),
    ...embedOptions(url.searchParams),
    // Only the two fields the header shows are serialised: the rest of the row
    // (owner id, flags, timestamps) has no business reaching an anonymous
    // viewer just because the site is shared.
    website: { name: website.name, url: website.url },
  };
}

/** Same reason as the owner dashboard: the URL column is a free string. */
function siteHref(url: string) {
  return /^https?:\/\//i.test(url) ? url : `https://${url}`;
}

/**
 * Tells the page framing this one how tall it is, so the embed code can size
 * its iframe to fit instead of scrolling inside it. Only in embed mode, and
 * only to a parent that exists.
 */
function useReportHeight(enabled: boolean) {
  useEffect(() => {
    if (!enabled || window.parent === window) {
      return;
    }

    const report = () => {
      window.parent.postMessage(
        { type: "aurora:height", height: document.documentElement.scrollHeight },
        "*",
      );
    };

    const observer = new ResizeObserver(report);

    observer.observe(document.body);

    return () => {
      observer.disconnect();
    };
  }, [enabled]);
}

export default function PublicAnalytics({ loaderData, params }: Route.ComponentProps) {
  const { website, embed, transparent } = loaderData;

  useReportHeight(embed);

  if (embed) {
    return (
      <main
        className={cn(
          "flex flex-col gap-4 p-3 md:p-4",
          transparent ? "bg-transparent" : "min-h-svh bg-background",
        )}
      >
        <AnalyticsDashboard data={loaderData} exportPath={`/websites/${params.id}/export.csv`} />
        <p className="text-xs text-muted-foreground">
          {website.name} statistics by{" "}
          <a
            href="https://github.com/askides/aurora"
            target="_blank"
            rel="noreferrer"
            className="underline underline-offset-4 hover:text-foreground"
          >
            Aurora
          </a>
          , cookie-free analytics.
        </p>
      </main>
    );
  }

  return (
    <PublicShell>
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
        </PageHeader>

        <AnalyticsDashboard data={loaderData} exportPath={`/websites/${params.id}/export.csv`} />
      </Page>
    </PublicShell>
  );
}
