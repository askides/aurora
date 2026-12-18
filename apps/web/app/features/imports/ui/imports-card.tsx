import { Trash2Icon } from "lucide-react";
import { useFetcher } from "react-router";
import { Button } from "~/ui/primitives/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "~/ui/primitives/card";
import { Field, FieldDescription, FieldLabel } from "~/ui/primitives/field";
import { Input } from "~/ui/primitives/input";
import { Textarea } from "~/ui/primitives/textarea";

type ImportItem = {
  id: string;
  label: string;
  source: "csv" | "ga4";
  first_date: string;
  last_date: string;
};

type Answer = { ok?: boolean; imported?: string; error?: string };

function Result({ data }: { data: Answer | undefined }) {
  if (data?.error) {
    return <p className="text-xs text-destructive">{data.error}</p>;
  }

  return data?.imported ? <p className="text-xs text-muted-foreground">{data.imported}</p> : null;
}

/**
 * History from before Aurora, as daily totals. It is added to the dashboard's
 * figures, chart, pages and sources whenever no filter is applied.
 */
export function ImportsCard({ imports }: { imports: ImportItem[] }) {
  const csv = useFetcher<Answer>();
  const ga4 = useFetcher<Answer>();
  const remover = useFetcher();

  return (
    <Card>
      <CardHeader>
        <CardTitle>Import history</CardTitle>
        <CardDescription>
          Bring in daily totals from Google Analytics or a CSV, so the dashboard reaches back past
          the day you added Aurora. Imported days are added to the figures, the chart, Pages and
          Sources when no filter is on. Days Aurora already tracked are skipped.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        {imports.length > 0 && (
          <ul className="flex flex-col divide-y rounded-lg border">
            {imports.map((item) => {
              return (
                <li key={item.id} className="flex items-center justify-between gap-3 p-3">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium">{item.label}</div>
                    <div className="text-xs text-muted-foreground">
                      {item.source === "ga4" ? "Google Analytics" : "CSV"} · {item.first_date} to{" "}
                      {item.last_date}
                    </div>
                  </div>
                  <remover.Form method="post">
                    <input type="hidden" name="intent" value="delete-import" />
                    <input type="hidden" name="import" value={item.id} />
                    <Button
                      type="submit"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Delete the import ${item.label}`}
                    >
                      <Trash2Icon />
                    </Button>
                  </remover.Form>
                </li>
              );
            })}
          </ul>
        )}

        <ga4.Form method="post" className="flex flex-col gap-3">
          <input type="hidden" name="intent" value="import-ga4" />
          <div className="text-sm font-medium">From Google Analytics 4</div>
          <FieldDescription className="text-xs">
            In Google Cloud, create a service account with a JSON key and enable the Google
            Analytics Data API. Then add the service account&apos;s email as a Viewer on your GA4
            property. The key is used for this import only and is not stored.
          </FieldDescription>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor="ga4-property">Property id</FieldLabel>
              <Input
                id="ga4-property"
                name="property"
                inputMode="numeric"
                placeholder="123456789"
                required
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="ga4-start">First day</FieldLabel>
              <Input id="ga4-start" name="start" type="date" defaultValue="2023-01-01" required />
            </Field>
          </div>
          <Field>
            <FieldLabel htmlFor="ga4-key">Service account key</FieldLabel>
            <Textarea
              id="ga4-key"
              name="key"
              rows={3}
              className="font-mono text-xs"
              placeholder='{"type": "service_account", ...}'
              autoComplete="off"
              spellCheck={false}
              required
            />
          </Field>
          <div className="flex items-center gap-3">
            <Button type="submit" variant="outline" disabled={ga4.state !== "idle"}>
              {ga4.state === "idle" ? "Import from Google Analytics" : "Importing…"}
            </Button>
            <Result data={ga4.data} />
          </div>
        </ga4.Form>

        <csv.Form
          method="post"
          encType="multipart/form-data"
          className="flex flex-col gap-3 border-t pt-4"
        >
          <input type="hidden" name="intent" value="import-csv" />
          <div className="text-sm font-medium">From CSV</div>
          <FieldDescription className="text-xs">
            Up to three files, told apart by their columns. Daily totals:{" "}
            <code className="font-mono">date, visitors, pageviews</code>, optionally{" "}
            <code className="font-mono">sessions, bounces, avg_duration</code> (seconds). Pages:{" "}
            <code className="font-mono">date, path, pageviews, visitors</code>. Sources:{" "}
            <code className="font-mono">date, source, visitors</code>. GA4 report exports with the
            same columns work as they are.
          </FieldDescription>
          <div className="flex items-center gap-3">
            <Input
              name="files"
              type="file"
              accept=".csv,text/csv"
              multiple
              aria-label="CSV files"
              className="max-w-sm"
              required
            />
            <Button type="submit" variant="outline" disabled={csv.state !== "idle"}>
              {csv.state === "idle" ? "Import CSV" : "Importing…"}
            </Button>
          </div>
          <Result data={csv.data} />
        </csv.Form>
      </CardContent>
    </Card>
  );
}
