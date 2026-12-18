import { type FetcherWithComponents, useFetcher } from "react-router";
import { Badge } from "~/ui/primitives/badge";
import { Button } from "~/ui/primitives/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "~/ui/primitives/card";
import { Input } from "~/ui/primitives/input";

export type TwoFactorState =
  | { status: "off" }
  | { status: "enrolling"; secret: string; qr: string }
  | { status: "on"; since: Date | string; recoveryLeft: number };

type Answer = { error?: string; recoveryCodes?: string[] };

function CodeForm({
  intent,
  label,
  fetcher,
}: {
  intent: string;
  label: string;
  fetcher: FetcherWithComponents<Answer>;
}) {
  return (
    <fetcher.Form method="post" className="flex flex-col gap-1.5">
      <input type="hidden" name="intent" value={intent} />
      <div className="flex gap-2">
        <Input
          name="code"
          autoComplete="one-time-code"
          inputMode="numeric"
          placeholder="123456"
          aria-label="Code from your authenticator app"
          className="max-w-40 font-mono tracking-widest"
          required
        />
        <Button
          type="submit"
          variant={intent === "disable-2fa" ? "destructive" : "default"}
          disabled={fetcher.state !== "idle"}
        >
          {label}
        </Button>
      </div>
      {fetcher.data?.error && <p className="text-xs text-destructive">{fetcher.data.error}</p>}
    </fetcher.Form>
  );
}

/**
 * Two-factor sign-in with an authenticator app. Recovery codes are shown once,
 * straight from the answer to turning it on, and stored only as hashes.
 */
export function TwoFactorCard({ state }: { state: TwoFactorState }) {
  const starter = useFetcher();
  // Held here rather than in the form: turning it on swaps the form out, and
  // the recovery codes in its answer must outlive that.
  const confirmer = useFetcher<Answer>();
  const disabler = useFetcher<Answer>();
  const recoveryCodes = state.status === "on" ? confirmer.data?.recoveryCodes : undefined;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          Two-factor sign-in
          {state.status === "on" && <Badge variant="secondary">On</Badge>}
        </CardTitle>
        <CardDescription>
          Ask for a code from an authenticator app (1Password, Google Authenticator, Aegis and the
          like) after your password. API keys are not affected.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {recoveryCodes && (
          <div className="flex flex-col gap-2 rounded-lg border border-primary/40 bg-primary/5 p-3">
            <span className="text-xs font-medium">
              Save these recovery codes somewhere safe. Each one signs you in once if you lose your
              phone, and they will not be shown again.
            </span>
            <ul className="grid grid-cols-2 gap-1 font-mono text-sm sm:grid-cols-5">
              {recoveryCodes.map((code) => {
                return <li key={code}>{code}</li>;
              })}
            </ul>
          </div>
        )}

        {state.status === "off" && (
          <starter.Form method="post">
            <input type="hidden" name="intent" value="start-2fa" />
            <Button type="submit" variant="outline" disabled={starter.state !== "idle"}>
              Set up two-factor sign-in
            </Button>
          </starter.Form>
        )}

        {state.status === "enrolling" && (
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
            <div
              className="size-40 shrink-0 rounded-lg bg-white p-1"
              role="img"
              aria-label="QR code for your authenticator app"
              // Generated on the server by the qrcode package from our own URI.
              // oxlint-disable-next-line react/no-danger
              dangerouslySetInnerHTML={{ __html: state.qr }}
            />
            <div className="flex flex-col gap-3">
              <p className="text-sm text-muted-foreground">
                Scan the code with your app, or enter this key by hand:
                <code className="mt-1 block font-mono text-xs break-all text-foreground">
                  {state.secret.replace(/(.{4})/g, "$1 ").trim()}
                </code>
              </p>
              <p className="text-sm">Then type the code it shows to finish.</p>
              <CodeForm intent="confirm-2fa" label="Turn on" fetcher={confirmer} />
            </div>
          </div>
        )}

        {state.status === "on" && (
          <div className="flex flex-col gap-2">
            <p className="text-sm text-muted-foreground">
              On since{" "}
              {new Intl.DateTimeFormat("en-US", { dateStyle: "medium" }).format(
                new Date(state.since),
              )}
              . {state.recoveryLeft} recovery {state.recoveryLeft === 1 ? "code" : "codes"} left.
            </p>
            <p className="text-sm">To turn it off, enter a current code.</p>
            <CodeForm intent="disable-2fa" label="Turn off" fetcher={disabler} />
          </div>
        )}
      </CardContent>
    </Card>
  );
}
