import { ArrowRightIcon, CircleAlertIcon } from "lucide-react";
import { Form, Link, redirect, useNavigation } from "react-router";
import { z } from "zod";
import { limitAuthAttempts } from "~/features/auth/server/attempts.server";
import { verify } from "~/features/auth/server/hash.server";
import { getUserByEmail } from "~/features/auth/server/queries.server";
import { maySignUp } from "~/features/auth/server/registration.server";
import {
  createUserSession,
  getCurrentUser,
  startSecondFactor,
} from "~/features/auth/server/session.server";
import { twoFactorEnabled } from "~/features/auth/server/two-factor.server";
import { safeRedirect } from "~/features/auth/shared/redirect";
import { inviteIsLive } from "~/features/sites/server/members.server";
import { AuthAside, AuthHeading, AuthLayout } from "~/shell/auth-layout";
import { Alert, AlertTitle } from "~/ui/primitives/alert";
import { Button } from "~/ui/primitives/button";
import { Field, FieldGroup, FieldLabel } from "~/ui/primitives/field";
import { Input } from "~/ui/primitives/input";
import { Spinner } from "~/ui/primitives/spinner";
import type { Route } from "./+types/signin";

export const meta = () => {
  return [{ title: "Sign in — Aurora" }];
};

export const signInSchema = z.object({
  email: z.email("Enter a valid email address"),
  password: z.string().min(1, "Password is required"),
});

export async function loader({ request }: Route.LoaderArgs) {
  if (await getCurrentUser(request)) {
    return redirect("/");
  }

  const redirectTo = safeRedirect(new URL(request.url).searchParams.get("redirectTo"));

  return {
    redirectTo,
    // Not offered when it would only lead to a page saying sign-up is closed.
    canSignUp: await maySignUp(redirectTo, inviteIsLive),
  };
}

export async function action({ request }: Route.ActionArgs) {
  // Before the body is read and long before bcrypt runs.
  const limited = limitAuthAttempts(request);

  if (limited) {
    return limited;
  }

  const formData = await request.formData();

  const parsed = signInSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
  });

  if (!parsed.success) {
    return { error: parsed.error.issues[0].message };
  }

  // Lowercased to match what /signup stores: Postgres compares text exactly, so
  // an address typed with different capitalisation than it was registered with
  // would otherwise find no row and read as a wrong password.
  const user = await getUserByEmail(parsed.data.email.trim().toLowerCase());

  // Same message either way, so the response can't be used to probe for emails.
  if (!user || !verify(parsed.data.password, user.password)) {
    return { error: "Invalid email or password." };
  }

  // The hidden field is as untrusted as the query string it was filled from.
  const redirectTo = safeRedirect(formData.get("redirectTo")?.toString());

  if (twoFactorEnabled(user)) {
    return startSecondFactor(user, redirectTo);
  }

  return createUserSession(user, redirectTo);
}

export default function SignIn({ loaderData, actionData }: Route.ComponentProps) {
  const navigation = useNavigation();
  const isSubmitting = navigation.formAction === "/signin";

  return (
    <AuthLayout
      aside={
        <AuthAside
          title="Measure everything. Track no one."
          description="Aurora counts your traffic without cookies, fingerprints, or a third party in the middle — and keeps every event in a database only you can reach."
        />
      }
    >
      <div className="flex flex-col gap-7">
        <AuthHeading title="Sign in" description="Welcome back. Your instance, your data." />

        <Form method="post">
          <input type="hidden" name="redirectTo" value={loaderData.redirectTo} />

          <FieldGroup>
            {actionData?.error && (
              <Alert variant="destructive">
                <CircleAlertIcon />
                <AlertTitle>{actionData.error}</AlertTitle>
              </Alert>
            )}

            <Field>
              <FieldLabel htmlFor="email">Email</FieldLabel>
              <Input
                id="email"
                name="email"
                type="email"
                autoComplete="email"
                placeholder="you@example.com"
                className="h-9"
                required
              />
            </Field>

            <Field>
              <FieldLabel htmlFor="password">Password</FieldLabel>
              <Input
                id="password"
                name="password"
                type="password"
                autoComplete="current-password"
                className="h-9"
                required
              />
            </Field>

            <Button type="submit" size="lg" className="w-full" disabled={isSubmitting}>
              {isSubmitting ? (
                <>
                  <Spinner />
                  Signing in…
                </>
              ) : (
                <>
                  Sign in
                  <ArrowRightIcon className="transition-transform group-hover/button:translate-x-0.5" />
                </>
              )}
            </Button>
          </FieldGroup>
        </Form>

        {loaderData.canSignUp ? (
          <p className="text-sm text-muted-foreground">
            Don&apos;t have an account?{" "}
            <Link
              to={
                loaderData.redirectTo.startsWith("/invite/")
                  ? `/signup?${new URLSearchParams({ redirectTo: loaderData.redirectTo })}`
                  : "/signup"
              }
              className="font-medium text-foreground underline underline-offset-4 hover:text-primary"
            >
              Create one
            </Link>
            .
          </p>
        ) : null}
      </div>
    </AuthLayout>
  );
}
