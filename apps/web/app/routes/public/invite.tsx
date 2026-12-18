import { Form, Link, redirect, useNavigation } from "react-router";
import { getCurrentUser } from "~/features/auth/server/session.server";
import { acceptInvite, findInvite, roleOn } from "~/features/sites/server/members.server";
import { ROLE_HINTS } from "~/features/sites/shared/roles";
import { AuthAside, AuthHeading, AuthLayout } from "~/shell/auth-layout";
import { Button, buttonVariants } from "~/ui/primitives/button";
import { Spinner } from "~/ui/primitives/spinner";
import type { Route } from "./+types/invite";

export const meta = () => {
  return [{ title: "Invitation — Aurora" }];
};

/**
 * An invite link. Outside the app shell, so someone without an account yet
 * sees what they were invited to before being asked to make one; accepting
 * still needs a session, and signing in or up comes back here.
 */
export async function loader({ request, params }: Route.LoaderArgs) {
  const found = await findInvite(params.token);
  const user = await getCurrentUser(request);

  if (!found) {
    return { state: "gone" as const };
  }

  const here = `/invite/${params.token}`;
  const back = new URLSearchParams({ redirectTo: here });

  if (!user) {
    return {
      state: "signed-out" as const,
      site: found.website.name,
      role: found.invite.role,
      signin: `/signin?${back}`,
      signup: `/signup?${back}`,
    };
  }

  // Someone who already holds this role or more has nothing to accept.
  const role = await roleOn(user.id, found.website);

  if (
    role === "owner" ||
    role === "admin" ||
    (role === "viewer" && found.invite.role === "viewer")
  ) {
    return redirect(`/websites/${found.website.id}/analytics`);
  }

  return {
    state: "ready" as const,
    site: found.website.name,
    role: found.invite.role,
    email: user.email,
  };
}

export async function action({ request, params }: Route.ActionArgs) {
  const user = await getCurrentUser(request);

  if (!user) {
    throw redirect(`/signin?${new URLSearchParams({ redirectTo: `/invite/${params.token}` })}`);
  }

  const wid = await acceptInvite(params.token, user.id);

  if (!wid) {
    return { error: "This invitation has already been used or has expired." };
  }

  return redirect(`/websites/${wid}/analytics`);
}

export default function Invite({ loaderData, actionData }: Route.ComponentProps) {
  const navigation = useNavigation();

  return (
    <AuthLayout
      className="max-w-md"
      aside={
        <AuthAside
          title="Measure everything. Track no one."
          description="Aurora is cookie-free analytics. A shared site shows you its dashboard without anyone's visitors being tracked across the web."
        />
      }
    >
      {loaderData.state === "gone" ? (
        <div className="flex flex-col gap-6">
          <AuthHeading
            title="This invitation has expired"
            description="Invitations work once and last seven days. Ask whoever sent it for a new link."
          />
          <Link to="/" className={buttonVariants({ variant: "outline" })}>
            Go to Aurora
          </Link>
        </div>
      ) : (
        <div className="flex flex-col gap-6">
          <AuthHeading
            title={`Join ${loaderData.site}`}
            description={`You've been invited as ${loaderData.role === "admin" ? "an admin" : "a viewer"}. ${ROLE_HINTS[loaderData.role]}`}
          />

          {loaderData.state === "signed-out" ? (
            <div className="flex flex-col gap-2">
              <Link to={loaderData.signin} className={buttonVariants({ size: "lg" })}>
                Sign in to accept
              </Link>
              <Link
                to={loaderData.signup}
                className={buttonVariants({ size: "lg", variant: "outline" })}
              >
                Create an account
              </Link>
            </div>
          ) : (
            <Form method="post" className="flex flex-col gap-3">
              <p className="text-sm text-muted-foreground">
                Signed in as <span className="text-foreground">{loaderData.email}</span>.
              </p>
              {actionData?.error && <p className="text-sm text-destructive">{actionData.error}</p>}
              <Button type="submit" size="lg" disabled={navigation.state !== "idle"}>
                {navigation.state !== "idle" && <Spinner />}
                Accept invitation
              </Button>
            </Form>
          )}
        </div>
      )}
    </AuthLayout>
  );
}
