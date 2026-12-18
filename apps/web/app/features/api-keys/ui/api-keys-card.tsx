import { CopyIcon, Trash2Icon } from "lucide-react";
import { useFetcher } from "react-router";
import { toast } from "sonner";
import { Button } from "~/ui/primitives/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "~/ui/primitives/card";
import { Input } from "~/ui/primitives/input";

export type ApiKeyItem = {
  id: string;
  name: string;
  prefix: string;
  created_at: Date | string;
  last_used_at: Date | string | null;
};

const when = (value: Date | string | null) => {
  return value
    ? new Intl.DateTimeFormat("en-US", { dateStyle: "medium" }).format(new Date(value))
    : "never";
};

/**
 * Keys for the stats API. A new key is shown once, in this card, straight from
 * the action's answer; only its hash is stored, so it cannot be shown again.
 */
export function ApiKeysCard({ keys, origin }: { keys: ApiKeyItem[]; origin: string }) {
  const creator = useFetcher<{ key?: string; error?: string }>();
  const revoker = useFetcher();
  const fresh = creator.data?.key;

  return (
    <Card>
      <CardHeader>
        <CardTitle>API keys</CardTitle>
        <CardDescription>
          Read your sites&apos; statistics from scripts and other tools. A key can read every site
          you own or that is shared with you. Send it as{" "}
          <code className="font-mono">Authorization: Bearer &lt;key&gt;</code> to{" "}
          <code className="font-mono">{origin}/api/v2/sites</code> or{" "}
          <code className="font-mono">/api/v2/sites/&lt;id&gt;/stats</code>, which takes the same
          query string as the dashboard. The same key connects an AI assistant to{" "}
          <code className="font-mono">{origin}/api/mcp</code>, Aurora&apos;s MCP server.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {fresh && (
          <div className="flex flex-col gap-1.5 rounded-lg border border-primary/40 bg-primary/5 p-3">
            <span className="text-xs font-medium">
              Copy this key now. It will not be shown again.
            </span>
            <div className="flex items-center gap-2">
              <code className="min-w-0 flex-1 truncate font-mono text-xs">{fresh}</code>
              <Button
                variant="outline"
                size="icon-sm"
                aria-label="Copy key"
                onClick={() => {
                  navigator.clipboard.writeText(fresh).then(
                    () => {
                      return toast.success("Key copied");
                    },
                    () => {
                      return toast.error("Clipboard is blocked. Select the key and copy it.");
                    },
                  );
                }}
              >
                <CopyIcon />
              </Button>
            </div>
          </div>
        )}

        {keys.length > 0 && (
          <ul className="flex flex-col divide-y rounded-lg border">
            {keys.map((key) => {
              return (
                <li key={key.id} className="flex items-center justify-between gap-3 p-3">
                  <div className="min-w-0">
                    <div className="text-sm font-medium">{key.name}</div>
                    <div className="text-xs text-muted-foreground">
                      <code className="font-mono">{key.prefix}…</code> · created{" "}
                      {when(key.created_at)} · last used {when(key.last_used_at)}
                    </div>
                  </div>
                  <revoker.Form method="post">
                    <input type="hidden" name="intent" value="revoke-key" />
                    <input type="hidden" name="id" value={key.id} />
                    <Button
                      type="submit"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Revoke the ${key.name} key`}
                    >
                      <Trash2Icon />
                    </Button>
                  </revoker.Form>
                </li>
              );
            })}
          </ul>
        )}

        <creator.Form method="post" className="flex gap-2" key={fresh ?? "new"}>
          <input type="hidden" name="intent" value="create-key" />
          <Input
            name="name"
            placeholder="Key name, e.g. Reporting script"
            aria-label="Key name"
            required
          />
          <Button type="submit" variant="outline" disabled={creator.state !== "idle"}>
            Create key
          </Button>
        </creator.Form>
        {creator.data?.error && <p className="text-xs text-destructive">{creator.data.error}</p>}
      </CardContent>
    </Card>
  );
}
