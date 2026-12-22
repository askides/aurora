import { CopyIcon, TriangleAlertIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { Form, useNavigation } from "react-router";
import { toast } from "sonner";
import { z } from "zod";
import { Alert, AlertTitle } from "~/ui/primitives/alert";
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
import { Card, CardContent, CardHeader, CardTitle } from "~/ui/primitives/card";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldTitle,
} from "~/ui/primitives/field";
import { Input } from "~/ui/primitives/input";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "~/ui/primitives/input-group";
import { Spinner } from "~/ui/primitives/spinner";
import { Switch } from "~/ui/primitives/switch";
import { Textarea } from "~/ui/primitives/textarea";

/**
 * Lives with the form it validates — the create and edit routes both submit
 * these exact fields, so keeping one schema here avoids the two drifting.
 */
export const websiteSchema = z.object({
  name: z.string().min(1, "Name is required"),
  url: z.string().min(1, "URL is required"),
  is_public: z.boolean(),
});

export type WebsiteFormValues = {
  name?: string;
  url?: string;
  is_public?: boolean;
  excluded_ips?: string[];
  excluded_paths?: string[];
};

// Stable reference so the default doesn't change identity on every render.
const NO_VALUES: WebsiteFormValues = {};

function copyToClipboard(text: string, message: string) {
  navigator.clipboard.writeText(text).then(
    () => {
      return toast.success(message);
    },
    () => {
      return toast.error("Clipboard is blocked. Select the text and copy it.");
    },
  );
}

function FormError({ error }: { error?: string }) {
  if (!error) {
    return null;
  }

  return (
    <Alert variant="destructive">
      <TriangleAlertIcon />
      <AlertTitle>{error}</AlertTitle>
    </Alert>
  );
}

function SaveButton({ intent }: { intent: string }) {
  const navigation = useNavigation();
  const isSubmitting = navigation.formData?.get("intent") === intent;

  return (
    <div className="flex justify-end">
      <Button type="submit" disabled={isSubmitting}>
        {isSubmitting && <Spinner />}
        Save changes
      </Button>
    </div>
  );
}

<<<<<<< HEAD
const GENERAL_FORM = "website-general";

=======
>>>>>>> origin/main
/** Name, address and sharing. Saved on its own, apart from the exclusions. */
export function GeneralForm({
  values = NO_VALUES,
  error,
  shareLink,
  embed,
}: {
  values?: WebsiteFormValues;
  error?: string;
  shareLink?: string;
  /** The iframe that shows the public dashboard on another site. */
  embed?: string;
}) {
  // Mirrors the uncontrolled switch so the share link appears the moment it is
  // turned on, without waiting for a save round-trip.
  const [isPublic, setIsPublic] = useState(values.is_public ?? false);
  const [confirmingNewLink, setConfirmingNewLink] = useState(false);

  // The confirmation closes once the new link has arrived, not on the click:
  // its button has to stay in the page for the form it belongs to to submit.
  useEffect(() => {
    setConfirmingNewLink(false);
  }, [shareLink]);

  return (
<<<<<<< HEAD
    <Form method="post" id={GENERAL_FORM} className="flex flex-col gap-4">
=======
    <Form method="post" className="flex flex-col gap-4">
>>>>>>> origin/main
      <input type="hidden" name="intent" value="general" />
      <FormError error={error} />

      <Card>
        <CardHeader>
          <CardTitle>Details</CardTitle>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="name">Website name</FieldLabel>
              <Input id="name" name="name" defaultValue={values.name ?? ""} required />
            </Field>

            <Field>
              <FieldLabel htmlFor="url">Website URL</FieldLabel>
              <Input
                id="url"
                name="url"
                defaultValue={values.url ?? ""}
                placeholder="example.com"
                required
              />
            </Field>

            <Field orientation="horizontal">
              <FieldContent>
                <FieldLabel htmlFor="is_public">Share statistics</FieldLabel>
                <FieldDescription>
                  Publishes a read-only copy of this dashboard at a public link. Turn it off at any
                  time.
                </FieldDescription>
              </FieldContent>
              <Switch
                id="is_public"
                name="is_public"
                value="on"
                defaultChecked={values.is_public ?? false}
                onCheckedChange={setIsPublic}
              />
            </Field>
          </FieldGroup>
        </CardContent>
      </Card>

      {isPublic && (shareLink || embed) && (
        <Card>
          <CardHeader>
            <CardTitle>Sharing</CardTitle>
          </CardHeader>
          <CardContent>
            <FieldGroup>
              {isPublic && shareLink && (
                <Field>
                  <FieldTitle>Public link</FieldTitle>
                  <InputGroup>
                    <InputGroupInput
                      readOnly
                      value={shareLink}
                      aria-label="Public link"
                      className="font-mono text-xs"
                    />
                    <InputGroupAddon align="inline-end">
                      <InputGroupButton
                        size="icon-xs"
                        aria-label="Copy link"
                        onClick={() => {
                          return copyToClipboard(shareLink, "Link copied");
                        }}
                      >
                        <CopyIcon />
                      </InputGroupButton>
                    </InputGroupAddon>
                  </InputGroup>
                </Field>
              )}

              {isPublic && embed && (
                <Field>
                  <FieldTitle>Embed code</FieldTitle>
                  <div className="relative">
                    <pre className="max-h-40 overflow-auto rounded-lg bg-muted px-3 py-2 pr-11 font-mono text-xs leading-6 break-all whitespace-pre-wrap">
                      {embed}
                    </pre>
                    <Button
                      type="button"
                      variant="outline"
                      size="icon-sm"
                      aria-label="Copy embed code"
                      className="absolute top-1 right-1"
                      onClick={() => {
                        return copyToClipboard(embed, "Embed code copied");
                      }}
                    >
                      <CopyIcon />
                    </Button>
                  </div>
                  <FieldDescription>
                    Shows the public dashboard inside another site, without Aurora&apos;s header.
                    Change <code className="font-mono">theme=light</code> to{" "}
                    <code className="font-mono">dark</code>, or add{" "}
                    <code className="font-mono">&amp;background=transparent</code>.
                  </FieldDescription>
                </Field>
              )}

              {values.is_public && (
                <Field orientation="horizontal">
                  <FieldContent>
                    <FieldTitle>New link</FieldTitle>
                    <FieldDescription>
                      Replaces the public link and the embed code. The ones you handed out before
                      stop working.
                    </FieldDescription>
                  </FieldContent>
                  <AlertDialog open={confirmingNewLink} onOpenChange={setConfirmingNewLink}>
                    <AlertDialogTrigger render={<Button type="button" variant="outline" />}>
                      Make a new link
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>Make a new link</AlertDialogTitle>
                        <AlertDialogDescription>
                          The current public link and every embed made with it will stop working.
                        </AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction
                          type="submit"
                          form={GENERAL_FORM}
                          name="reset_share"
                          value="1"
                        >
                          Make a new link
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                </Field>
              )}
            </FieldGroup>
          </CardContent>
        </Card>
      )}

      <SaveButton intent="general" />
    </Form>
  );
}

/** The snippet to paste, and what ingest should leave out. */
export function TrackingForm({
  values = NO_VALUES,
  error,
  snippet,
}: {
  values?: WebsiteFormValues;
  error?: string;
  snippet?: string;
}) {
  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>Install</CardTitle>
        </CardHeader>
        <CardContent>
          <FieldGroup>
            <Field>
              <FieldTitle>Tracking snippet</FieldTitle>
              <div className="relative">
                <pre className="overflow-x-auto rounded-lg bg-muted px-3 py-2 pr-11 font-mono text-xs leading-6">
                  {snippet}
                </pre>
                <Button
                  type="button"
                  variant="outline"
                  size="icon-sm"
                  aria-label="Copy snippet"
                  className="absolute top-1 right-1"
                  onClick={() => {
                    return copyToClipboard(snippet ?? "", "Snippet copied");
                  }}
                >
                  <CopyIcon />
                </Button>
              </div>
              <FieldDescription>
                Paste this in the &lt;head&gt; of every page you want to track.
              </FieldDescription>
            </Field>
          </FieldGroup>
        </CardContent>
      </Card>

      <Form method="post" className="flex flex-col gap-4">
        <input type="hidden" name="intent" value="exclusions" />
        <FormError error={error} />

        <Card>
          <CardHeader>
            <CardTitle>Exclusions</CardTitle>
          </CardHeader>
          <CardContent>
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="excluded_ips">IP addresses</FieldLabel>
                <Textarea
                  id="excluded_ips"
                  name="excluded_ips"
                  rows={3}
                  className="font-mono text-xs"
                  placeholder={"203.0.113.7\n198.51.100.0/24"}
                  defaultValue={(values.excluded_ips ?? []).join("\n")}
                />
                <FieldDescription>
                  One address or CIDR range per line. Visits from them are not counted. This needs
                  the visitor&apos;s real address, so set AURORA_IP_HEADER behind a proxy.
                </FieldDescription>
              </Field>

              <Field>
                <FieldLabel htmlFor="excluded_paths">Pages</FieldLabel>
                <Textarea
                  id="excluded_paths"
                  name="excluded_paths"
                  rows={3}
                  className="font-mono text-xs"
                  placeholder={"/admin/*\n/preview"}
                  defaultValue={(values.excluded_paths ?? []).join("\n")}
                />
                <FieldDescription>
                  One path per line. Use * as a wildcard: /admin/* skips everything under /admin.
                </FieldDescription>
              </Field>

              <Field>
                <FieldTitle>Your own visits</FieldTitle>
                <FieldDescription>
                  To stop counting yourself in one browser, open your site there, open the browser
                  console and run{" "}
                  <code className="font-mono">localStorage.aurora_ignore = &quot;true&quot;</code>.
                  The script only reads this flag; it never writes anything to the browser. Remove
                  it with{" "}
                  <code className="font-mono">
                    localStorage.removeItem(&quot;aurora_ignore&quot;)
                  </code>
                  .
                </FieldDescription>
              </Field>
            </FieldGroup>
          </CardContent>
        </Card>

        <SaveButton intent="exclusions" />
      </Form>
    </>
  );
}
