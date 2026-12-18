import { CircleAlertIcon } from "lucide-react";
import { Form, Link, redirect, useNavigation } from "react-router";
import { limitAuthAttempts } from "~/modules/auth/attempts.server";
import { createUserSession, pendingSecondFactor } from "~/modules/auth/session.server";
import { verifySecondFactor } from "~/modules/auth/two-factor.server";
import { Alert, AlertTitle } from "~/shared/ui/alert";
import { Button } from "~/shared/ui/button";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "~/shared/ui/field";
import { Input } from "~/shared/ui/input";
import { Spinner } from "~/shared/ui/spinner";
import { AuthAside, AuthHeading, AuthLayout } from "~/shell/auth-layout";
import type { Route } from "./+types/signin.verify";

export const meta = () => {
  return [{ title: "Two-factor sign-in — Aurora" }];
};

/** The second step of signing in, reachable only with a password just checked. */
export async function loader({ request }: Route.LoaderArgs) {
  if (!(await pendingSecondFactor(request))) {
    return redirect("/signin");
  }

  return null;
}

export async function action({ request }: Route.ActionArgs) {
  // Shares the sign-in budget, so the six digits cannot be guessed any faster
  // than a password could.
  const limited = limitAuthAttempts(request);

  if (limited) {
    return limited;
  }

  const pending = await pendingSecondFactor(request);

  if (!pending) {
    return redirect("/signin");
  }

  const code = String((await request.formData()).get("code") ?? "");

  if (!(await verifySecondFactor(pending.user, code, { allowRecovery: true }))) {
    return { error: "That code didn't work. Try the newest one from your app." };
  }

  return createUserSession(pending.user, pending.redirectTo);
}

export default function VerifySignIn({ actionData }: Route.ComponentProps) {
  const navigation = useNavigation();
  const isSubmitting = navigation.state === "submitting";

  return (
    <AuthLayout
      aside={
        <AuthAside
          title="Measure everything. Track no one."
          description="Your account has two-factor sign-in turned on, so a password alone is not enough."
        />
      }
    >
      <div className="flex flex-col gap-7">
        <AuthHeading
          title="Enter your code"
          description="Open your authenticator app and type the six-digit code for Aurora."
        />

        <Form method="post">
          <FieldGroup>
            {actionData?.error && (
              <Alert variant="destructive">
                <CircleAlertIcon />
                <AlertTitle>{actionData.error}</AlertTitle>
              </Alert>
            )}

            <Field>
              <FieldLabel htmlFor="code">Code</FieldLabel>
              <Input
                id="code"
                name="code"
                autoComplete="one-time-code"
                inputMode="numeric"
                className="h-9 font-mono tracking-widest"
                required
              />
              <FieldDescription className="text-xs">
                Lost your phone? Enter one of your recovery codes instead.
              </FieldDescription>
            </Field>

            <Button type="submit" size="lg" className="w-full" disabled={isSubmitting}>
              {isSubmitting && <Spinner />}
              Verify
            </Button>

            <FieldDescription className="text-center text-xs">
              <Link to="/signin" className="text-foreground hover:underline">
                Start over
              </Link>
            </FieldDescription>
          </FieldGroup>
        </Form>
      </div>
    </AuthLayout>
  );
}
