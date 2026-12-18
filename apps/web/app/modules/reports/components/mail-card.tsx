import { useFetcher } from "react-router";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "~/shared/ui/card";
import { Input } from "~/shared/ui/input";
import { Switch } from "~/shared/ui/switch";
import type { Subscriptions } from "../queries.server";

type Site = { id: string; name: string };

const NONE: Subscriptions = {
  reports: { weekly: false, monthly: false },
  alerts: { spike: null, drop: null },
};

function ReportSwitch({
  site,
  frequency,
  on,
}: {
  site: Site;
  frequency: "weekly" | "monthly";
  on: boolean;
}) {
  const fetcher = useFetcher();
  const pending = fetcher.formData ? fetcher.formData.get("on") === "true" : on;

  return (
    <label className="flex items-center gap-2 text-sm">
      <Switch
        checked={pending}
        aria-label={`${frequency === "weekly" ? "Weekly" : "Monthly"} report for ${site.name}`}
        onCheckedChange={(checked) => {
          fetcher.submit(
            { intent: "set-report", website: site.id, frequency, on: String(checked) },
            { method: "post" },
          );
        }}
      />
      {frequency === "weekly" ? "Weekly" : "Monthly"}
    </label>
  );
}

function AlertField({
  site,
  kind,
  threshold,
}: {
  site: Site;
  kind: "spike" | "drop";
  threshold: number | null;
}) {
  const fetcher = useFetcher();
  const label = kind === "spike" ? "Spike: visitors in an hour ≥" : "Drop: visitors in a day <";

  return (
    <fetcher.Form method="post" className="flex items-center gap-2 text-sm">
      <input type="hidden" name="intent" value="set-alert" />
      <input type="hidden" name="website" value={site.id} />
      <input type="hidden" name="kind" value={kind} />
      <span className="text-muted-foreground">{label}</span>
      <Input
        key={threshold ?? "off"}
        name="threshold"
        type="number"
        min={1}
        max={10_000_000}
        inputMode="numeric"
        placeholder="off"
        defaultValue={threshold ?? ""}
        aria-label={`${kind === "spike" ? "Spike" : "Drop"} alert threshold for ${site.name}`}
        className="h-7 w-24"
        onBlur={(event) => {
          // Saved on leaving the field, like the switches beside it; an empty
          // field turns the alert off.
          if (event.currentTarget.value !== String(threshold ?? "")) {
            fetcher.submit(event.currentTarget.form);
          }
        }}
      />
    </fetcher.Form>
  );
}

/**
 * Per site: a weekly or monthly digest, and alerts for a spike or a drop in
 * visitors, all mailed to the account's address. Each person picks their own,
 * viewers included.
 */
export function MailCard({
  sites,
  subscriptions,
  enabled,
}: {
  sites: Site[];
  subscriptions: Record<string, Subscriptions>;
  enabled: boolean;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Email reports and alerts</CardTitle>
        <CardDescription>
          {enabled
            ? "Reports cover the last whole week (Monday to Sunday) or month, in UTC, and arrive shortly after it ends. Alerts are checked every few minutes and sent at most twice a day."
            : "This Aurora has no outgoing mail configured, so nothing will be sent. Whoever runs it can set AURORA_SMTP_URL and AURORA_MAIL_FROM to turn it on."}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {sites.length === 0 ? (
          <p className="text-sm text-muted-foreground">Add a site first.</p>
        ) : (
          <ul className="flex flex-col divide-y rounded-lg border">
            {sites.map((site) => {
              const mine = subscriptions[site.id] ?? NONE;

              return (
                <li key={site.id} className="flex flex-col gap-2 p-3">
                  <div className="text-sm font-medium">{site.name}</div>
                  <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
                    <ReportSwitch site={site} frequency="weekly" on={mine.reports.weekly} />
                    <ReportSwitch site={site} frequency="monthly" on={mine.reports.monthly} />
                    <AlertField site={site} kind="spike" threshold={mine.alerts.spike} />
                    <AlertField site={site} kind="drop" threshold={mine.alerts.drop} />
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
