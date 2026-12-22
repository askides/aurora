import { TriangleAlertIcon } from "lucide-react";
import { useEffect } from "react";
import { Form, redirect, useNavigation, useSearchParams } from "react-router";
import { toast } from "sonner";
import { z } from "zod";
import { createKey, listKeys, MAX_KEYS, revokeKey } from "~/features/api-keys/server/keys.server";
import { ApiKeysCard } from "~/features/api-keys/ui/api-keys-card";
import { limitAuthAttempts } from "~/features/auth/server/attempts.server";
import { verify } from "~/features/auth/server/hash.server";
import { getUser, updateUser } from "~/features/auth/server/queries.server";
import { requireUser, userSessionCookie } from "~/features/auth/server/session.server";
import { twoFactorAction } from "~/features/auth/server/two-factor-actions.server";
import { enrollment } from "~/features/auth/server/two-factor.server";
import { TwoFactorCard, type TwoFactorState } from "~/features/auth/ui/two-factor-card";
import { PageDescription, PageHeader, PageHeading, PageTitle } from "~/ui/components/page-header";
import { SettingsPage, useSettingsSection } from "~/ui/components/settings";
import { Alert, AlertTitle } from "~/ui/primitives/alert";
import { Button } from "~/ui/primitives/button";
import { Card, CardContent, CardHeader, CardTitle } from "~/ui/primitives/card";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "~/ui/primitives/field";
import { Input } from "~/ui/primitives/input";
import { Spinner } from "~/ui/primitives/spinner";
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

  const [keys, row] = await Promise.all([listKeys(user.id), getUser(user.id)]);

  // Only what the card shows: the secret goes out while enrolling, because the
  // person needs it to set up their app, and never once it is in force.
  const twoFactor: TwoFactorState = row?.totp_enabled_at
    ? { status: "on", since: row.totp_enabled_at, recoveryLeft: row.recovery_codes.length }
    : row?.totp_secret
      ? { status: "enrolling", ...(await enrollment(row.totp_secret, row.email)) }
      : { status: "off" };

  return { user, keys, origin: new URL(request.url).origin, twoFactor };
}

export async function action({ request }: Route.ActionArgs) {
  const user = await requireUser(request);
  const formData = await request.formData();
  const twoFactor = await twoFactorAction(user.id, formData);

  if (twoFactor) {
    return twoFactor;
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

  /**
   * The email is what signs in and the password is what proves it, so changing
   * either takes the current password. Without this, anyone holding a session
   * (a borrowed laptop, a copied cookie) could set a new password or move the
   * account to their own address and keep it for good. Wrong guesses count
   * against the same per-client limit as /signin.
   */
  if (newPassword || rest.email !== user.email) {
    const limited = limitAuthAttempts(request);

    if (limited) {
      return limited;
    }

    const current = await getUser(user.id);
    const currentPassword = String(formData.get("currentPassword") ?? "");

    if (!current || !currentPassword || !verify(currentPassword, current.password)) {
      return { error: "Enter your current password to change your email or password." };
    }
  }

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

const SECTIONS = [
  { id: "profile", label: "Profile" },
  { id: "security", label: "Two-factor" },
  { id: "api-keys", label: "API keys" },
] as const;

export default function Account({ loaderData, actionData }: Route.ComponentProps) {
  const { user, keys, origin } = loaderData;
  const section = useSettingsSection(SECTIONS);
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
      setSearchParams(
        (params) => {
          params.delete("updated");

          return params;
        },
        { replace: true },
      );
    }
  }, [updated, setSearchParams]);

  return (
    <SettingsPage
      sections={SECTIONS}
      active={section}
      header={
        <PageHeader>
          <PageHeading>
            <PageTitle>Account</PageTitle>
            <PageDescription>Your sign-in details for this Aurora instance.</PageDescription>
          </PageHeading>
        </PageHeader>
      }
    >
      {section === "profile" && <ProfileForm user={user} actionData={actionData} />}

      {section === "security" && <TwoFactorCard state={loaderData.twoFactor} />}

      {section === "api-keys" && <ApiKeysCard keys={keys} origin={origin} />}
    </SettingsPage>
  );
}

function ProfileForm({
  user,
  actionData,
}: {
  user: Route.ComponentProps["loaderData"]["user"];
  actionData: Route.ComponentProps["actionData"];
}) {
  const navigation = useNavigation();
  const isSubmitting = navigation.state === "submitting";

  return (
    <>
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
                <FieldLabel htmlFor="currentPassword">Current password</FieldLabel>
                <Input
                  id="currentPassword"
                  name="currentPassword"
                  type="password"
                  autoComplete="current-password"
                />
                <FieldDescription>Needed to change your email or password.</FieldDescription>
              </Field>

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
    </>
  );
}
