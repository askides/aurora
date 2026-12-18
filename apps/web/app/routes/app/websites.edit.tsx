import { ChartLineIcon } from "lucide-react";
import { useEffect } from "react";
import { Form, Link, redirect, useNavigation } from "react-router";
import { toast } from "sonner";
import { requireUser } from "~/features/auth/server/session.server";
import {
  createFunnel,
  deleteFunnel,
  getFunnels,
  MAX_FUNNELS,
} from "~/features/funnels/server/queries.server";
import { parseSteps, stepsProblem } from "~/features/funnels/shared/steps";
import { FunnelsCard } from "~/features/funnels/ui/funnels-card";
import { importAction } from "~/features/imports/server/actions.server";
import { listImports } from "~/features/imports/server/queries.server";
import { ImportsCard } from "~/features/imports/ui/imports-card";
import { entriesOf, invalidIps } from "~/features/ingest/server/exclusions.server";
import { requireWebsiteRole } from "~/features/sites/server/access.server";
import { teamAction } from "~/features/sites/server/member-actions.server";
import { getTeam } from "~/features/sites/server/members.server";
import {
  deleteWebsite,
  resetShareToken,
  updateWebsite,
} from "~/features/sites/server/queries.server";
import { embedSnippet } from "~/features/sites/shared/embed";
import { MembersCard } from "~/features/sites/ui/members-card";
import { GeneralForm, TrackingForm, websiteSchema } from "~/features/sites/ui/website-form";
import {
  PageActions,
  PageDescription,
  PageHeader,
  PageHeading,
  PageTitle,
} from "~/ui/components/page-header";
import { SettingsPage, useSettingsSection } from "~/ui/components/settings";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "~/ui/primitives/alert-dialog";
import { Button } from "~/ui/primitives/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "~/ui/primitives/card";
import { Spinner } from "~/ui/primitives/spinner";
import type { Route } from "./+types/websites.edit";

export const meta = () => {
  return [{ title: "Website settings — Aurora" }];
};

export async function loader({ request, params }: Route.LoaderArgs) {
  const user = await requireUser(request);
  const { website, role } = await requireWebsiteRole(user.id, params.id, "admin");

  const origin = new URL(request.url).origin;

  return {
    website,
    role,
    selfId: user.id,
    team: await getTeam(website),
    imports: await listImports(website.id),
    funnels: await getFunnels(website.id),
    maxFunnels: MAX_FUNNELS,
    shareLink: `${origin}/share/${website.share_token}`,
    embed: embedSnippet(origin, website.share_token, website.name),
    snippet: `<script async defer src="${origin}/tracker.js" aurora-id="${website.id}"></script>`,
  };
}

export async function action({ request, params }: Route.ActionArgs) {
  const user = await requireUser(request);
  const { website, role } = await requireWebsiteRole(user.id, params.id, "admin");
  const formData = await request.formData();
  const origin = new URL(request.url).origin;

  // Admins change settings; deleting the site is the owner's alone.
  if (formData.get("intent") === "delete") {
    await requireWebsiteRole(user.id, params.id, "owner");
    await deleteWebsite(params.id);

    return redirect("/");
  }

  const imported = await importAction(website.id, formData);

  if (imported) {
    return imported;
  }

  const team = await teamAction({ website, role, uid: user.id, origin, formData });

  if (team) {
    return team;
  }

  if (formData.get("intent") === "create-funnel") {
    const name = String(formData.get("funnel_name") ?? "")
      .trim()
      .slice(0, 100);

    const steps = parseSteps(String(formData.get("funnel_steps") ?? ""));
    const problem = name ? stepsProblem(steps) : "A funnel needs a name.";

    if (problem) {
      return { error: problem };
    }

    if ((await getFunnels(params.id)).length >= MAX_FUNNELS) {
      return { error: `A site can have at most ${MAX_FUNNELS} funnels.` };
    }

    await createFunnel(params.id, name, steps);

    return { ok: true };
  }

  if (formData.get("intent") === "delete-funnel") {
    await deleteFunnel(params.id, String(formData.get("funnel") ?? ""));

    return { ok: true };
  }

  if (formData.has("reset_share")) {
    await resetShareToken(params.id);

    return { ok: true, message: "New link made" };
  }

  if (formData.get("intent") === "exclusions") {
    const excludedIps = entriesOf(formData.get("excluded_ips") as string | null);
    const invalid = invalidIps(excludedIps);

    if (invalid.length > 0) {
      return { error: `Not an IP address or CIDR range: ${invalid.slice(0, 3).join(", ")}` };
    }

    await updateWebsite(params.id, {
      excluded_ips: excludedIps,
      excluded_paths: entriesOf(formData.get("excluded_paths") as string | null),
    });

    return { ok: true };
  }

  const parsed = websiteSchema.safeParse({
    name: formData.get("name"),
    url: formData.get("url"),
    is_public: formData.get("is_public") === "on",
  });

  if (!parsed.success) {
    return { error: parsed.error.issues[0].message };
  }

  await updateWebsite(params.id, parsed.data);

  return { ok: true };
}

const SECTIONS = [
  { id: "general", label: "General" },
  { id: "tracking", label: "Tracking" },
  { id: "funnels", label: "Funnels" },
  { id: "import", label: "Import" },
  { id: "members", label: "Members" },
] as const;

export default function EditWebsite({ loaderData, actionData }: Route.ComponentProps) {
  const { website, role, selfId, team, imports, funnels, maxFunnels, shareLink, snippet, embed } =
    loaderData;

  const navigation = useNavigation();
  const isDeleting = navigation.formData?.get("intent") === "delete";

  useEffect(() => {
    if (actionData && "ok" in actionData) {
      toast.success("message" in actionData ? actionData.message : "Changes saved");
    }
  }, [actionData]);

  const section = useSettingsSection(SECTIONS);
  const error = actionData && "error" in actionData ? actionData.error : undefined;

  return (
    <SettingsPage
      sections={SECTIONS}
      active={section}
      header={
        <PageHeader>
          <PageHeading>
            <PageTitle>{website.name}</PageTitle>
            <PageDescription>{website.url}</PageDescription>
          </PageHeading>
          <PageActions>
            <Button variant="outline" render={<Link to={`/websites/${website.id}/analytics`} />}>
              <ChartLineIcon />
              View analytics
            </Button>
          </PageActions>
        </PageHeader>
      }
    >
      {section === "general" && (
        <>
          <GeneralForm values={website} error={error} shareLink={shareLink} embed={embed} />

          {/* Card's default ring is swapped for a destructive border, not stacked with it. */}
          {role === "owner" && (
            <Card className="border border-destructive/40 ring-0">
              <CardHeader>
                <CardTitle>Danger zone</CardTitle>
                <CardDescription>
                  Deleting {website.name} removes every pageview recorded for it. This cannot be
                  undone.
                </CardDescription>
              </CardHeader>
              <CardContent className="flex justify-end">
                <AlertDialog>
                  <AlertDialogTrigger render={<Button variant="destructive" />}>
                    Delete website
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>Delete website</AlertDialogTitle>
                      <AlertDialogDescription>
                        {website.name} and every pageview recorded for it will be deleted
                        permanently.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Cancel</AlertDialogCancel>
                      <Form method="post">
                        <input type="hidden" name="intent" value="delete" />
                        <AlertDialogAction
                          type="submit"
                          variant="destructive"
                          disabled={isDeleting}
                        >
                          {isDeleting && <Spinner />}
                          Delete
                        </AlertDialogAction>
                      </Form>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </CardContent>
            </Card>
          )}
        </>
      )}

      {section === "tracking" && <TrackingForm values={website} error={error} snippet={snippet} />}

      {section === "funnels" && <FunnelsCard funnels={funnels} max={maxFunnels} error={error} />}

      {section === "import" && <ImportsCard imports={imports} />}

      {section === "members" && (
        <MembersCard team={team} role={role} selfId={selfId} site={website.name} />
      )}
    </SettingsPage>
  );
}
