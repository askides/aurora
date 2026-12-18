import { TriangleAlertIcon } from "lucide-react";
import { useEffect } from "react";
import { Form, redirect, useNavigation, useSearchParams } from "react-router";
import { toast } from "sonner";
import { z } from "zod";
import { ApiKeysCard } from "~/modules/api/components/api-keys-card";
import { createKey, listKeys, MAX_KEYS, revokeKey } from "~/modules/api/keys.server";
import { TwoFactorCard, type TwoFactorState } from "~/modules/auth/components/two-factor-card";
import { getUser, updateUser } from "~/modules/auth/queries.server";
import { requireUser, userSessionCookie } from "~/modules/auth/session.server";
import { twoFactorAction } from "~/modules/auth/two-factor-actions.server";
import { enrollment } from "~/modules/auth/two-factor.server";
import { mailConfigured } from "~/modules/mail/mailer.server";
import { mailAction } from "~/modules/reports/actions.server";
import { MailCard } from "~/modules/reports/components/mail-card";
import { getSubscriptions } from "~/modules/reports/queries.server";
import { getUserWebsites } from "~/modules/websites/queries.server";
import {
  Page,
  PageDescription,
  PageHeader,
  PageHeading,
  PageTitle,
} from "~/shared/components/page-header";
import { Alert, AlertTitle } from "~/shared/ui/alert";
import { Button } from "~/shared/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "~/shared/ui/card";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "~/shared/ui/field";
import { Input } from "~/shared/ui/input";
import { Spinner } from "~/shared/ui/spinner";
import type { Route } from "./+types/account";

export const meta = () => {
  return [{ title: "Account — Aurora" }];
};

export const accountSchema = z.object({
  firstname: z.string().min(1, "First name is required"),
  lastname: z.string().min(1, "Last name is required"),
  email: z.email("Enter a valid email address"),
  // Blank means "leave the current password alone".
  password: z
    .string()
    .min(8, "Password must be at least 8 characters")
    .optional()
    .or(z.literal("")),
});

export async function loader({ request }: Route.LoaderArgs) {
  const user = await requireUser(request);

  const [keys, sites, subscriptions, row] = await Promise.all([
    listKeys(user.id),
    getUserWebsites(user.id),
    getSubscriptions(user.id),
    getUser(user.id),
  ]);

  // Only what the card shows: the secret goes out while enrolling, because the
  // person needs it to set up their app, and never once it is in force.
  const twoFactor: TwoFactorState = row?.totp_enabled_at
    ? { status: "on", since: row.totp_enabled_at, recoveryLeft: row.recovery_codes.length }
    : row?.totp_secret
      ? { status: "enrolling", ...(await enrollment(row.totp_secret, row.email)) }
      : { status: "off" };

  return {
    user,
    keys,
    origin: new URL(request.url).origin,
    sites: sites.map((site) => {
      return { id: site.id, name: site.name };
    }),
    subscriptions,
    mailEnabled: mailConfigured(),
    twoFactor,
  };
}

export async function action({ request }: Route.ActionArgs) {
  const user = await requireUser(request);
  const formData = await request.formData();
  const mail = (await twoFactorAction(user.id, formData)) ?? (await mailAction(user.id, formData));

  if (mail) {
    return mail;
  }

  if (formData.get("intent") === "create-key") {
    const name = String(formData.get("name") ?? "")
      .trim()
      .slice(0, 80);

    if (!name) {
      return { error: "Give the key a name." };
    }

    if ((await listKeys(user.id)).length >= MAX_KEYS) {
      return { error: `You can have at most ${MAX_KEYS} keys. Revoke one first.` };
    }

    return { key: await createKey(user.id, name) };
  }

  if (formData.get("intent") === "revoke-key") {
    await revokeKey(user.id, String(formData.get("id") ?? ""));

    return { revoked: true };
  }

  const password = String(formData.get("password") ?? "");

  if (password && password !== String(formData.get("confirmPassword") ?? "")) {
    return { error: "Passwords do not match." };
  }

  const parsed = accountSchema.safeParse({
    firstname: formData.get("firstname"),
    lastname: formData.get("lastname"),
    email: formData.get("email"),
    password,
  });

  if (!parsed.success) {
    return { error: parsed.error.issues[0].message };
  }

  // An empty password field means "keep the existing one".
  const { password: newPassword, ...rest } = parsed.data;

  const updated = await updateUser(user.id, {
    ...rest,
    ...(newPassword ? { password: newPassword } : {}),
  });

  if (!newPassword) {
    return { ok: true };
  }

  // The new password ends every other session, this one included, so the
  // browser that changed it gets a fresh session and stays signed in. A
  // redirect rather than data: on a plain form post the page's loaders run in
  // the same request, still carrying the old cookie, and would sign this
  // browser out too.
  return redirect("/account?updated=1", {
    headers: { "Set-Cookie": await userSessionCookie(updated) },
  });
}

export default function Account({ loaderData, actionData }: Route.ComponentProps) {
  const { user, keys, origin } = loaderData;
  const navigation = useNavigation();
  const isSubmitting = navigation.state === "submitting";
  const [searchParams, setSearchParams] = useSearchParams();
  const updated = searchParams.has("updated");

  useEffect(() => {
    if (actionData && "ok" in actionData) {
      toast.success("Account updated");
    }
  }, [actionData]);

  // A password change redirects here to hand over the new session cookie.
  useEffect(() => {
    if (updated) {
      toast.success("Account updated");
      setSearchParams({}, { replace: true });
    }
  }, [updated, setSearchParams]);

  return (
    <Page className="max-w-2xl">
      <PageHeader>
        <PageHeading>
          <PageTitle>Account</PageTitle>
          <PageDescription>Your sign-in details for this Aurora instance.</PageDescription>
        </PageHeading>
      </PageHeader>

      {/* One form, two cards: the action reads every field in a single pass. */}
      <Form method="post" className="flex flex-col gap-4">
        {actionData && "error" in actionData && (
          <Alert variant="destructive">
            <TriangleAlertIcon />
            <AlertTitle>{actionData.error}</AlertTitle>
          </Alert>
        )}

        <Card>
          <CardHeader>
            <CardTitle>Profile</CardTitle>
          </CardHeader>
          <CardContent>
            <FieldGroup>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor="firstname">First name</FieldLabel>
                  <Input
                    id="firstname"
                    name="firstname"
                    defaultValue={user.firstname}
                    autoComplete="given-name"
                    required
                  />
                </Field>

                <Field>
                  <FieldLabel htmlFor="lastname">Last name</FieldLabel>
                  <Input
                    id="lastname"
                    name="lastname"
                    defaultValue={user.lastname}
                    autoComplete="family-name"
                    required
                  />
                </Field>
              </div>

              <Field>
                <FieldLabel htmlFor="email">Email</FieldLabel>
                <Input
                  id="email"
                  name="email"
                  type="email"
                  defaultValue={user.email}
                  autoComplete="email"
                  required
                />
              </Field>
            </FieldGroup>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Password</CardTitle>
          </CardHeader>
          <CardContent>
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="password">New password</FieldLabel>
                <Input id="password" name="password" type="password" autoComplete="new-password" />
                <FieldDescription>
                  Leave blank to keep your current password. Minimum 8 characters.
                </FieldDescription>
              </Field>

              <Field>
                <FieldLabel htmlFor="confirmPassword">Repeat new password</FieldLabel>
                <Input
                  id="confirmPassword"
                  name="confirmPassword"
                  type="password"
                  autoComplete="new-password"
                />
              </Field>
            </FieldGroup>
          </CardContent>
        </Card>

        <div className="flex justify-end">
          <Button type="submit" disabled={isSubmitting}>
            {isSubmitting && <Spinner />}
            Save changes
          </Button>
        </div>
      </Form>

      <TwoFactorCard state={loaderData.twoFactor} />

      <MailCard
        sites={loaderData.sites}
        subscriptions={loaderData.subscriptions}
        enabled={loaderData.mailEnabled}
      />

      <ApiKeysCard keys={keys} origin={origin} />
    </Page>
  );
}
