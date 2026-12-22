import { Trash2Icon } from "lucide-react";
import { Form } from "react-router";
import { type FunnelStep, MAX_STEPS, stepLabel } from "~/features/funnels/shared/steps";
import { Button } from "~/ui/primitives/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "~/ui/primitives/card";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "~/ui/primitives/field";
import { Input } from "~/ui/primitives/input";
import { Textarea } from "~/ui/primitives/textarea";

type FunnelSummary = { id: string; name: string; steps: FunnelStep[] };

/**
 * Funnels are defined here and drawn on the dashboard. Each action is its own
 * small form, posted to the settings route with an `intent`, so adding a
 * funnel never resubmits the site's other settings.
 */
export function FunnelsCard({
  funnels,
  max,
  error,
}: {
  funnels: FunnelSummary[];
  max: number;
  error?: string;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Funnels</CardTitle>
        <CardDescription>
          The steps you expect a visit to take, in order. The dashboard shows how many visits
          reached each one.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        {funnels.length > 0 && (
          <ul className="flex flex-col divide-y rounded-lg border">
            {funnels.map((funnel) => {
              return (
                <li key={funnel.id} className="flex items-start justify-between gap-3 p-3">
                  <div className="min-w-0">
                    <div className="text-sm font-medium">{funnel.name}</div>
                    <ol className="mt-1 text-xs text-muted-foreground">
                      {funnel.steps.map((step, index) => {
                        return (
                          // oxlint-disable-next-line react/no-array-index-key
                          <li key={index} className="truncate">
                            <span className="num">{index + 1}.</span> {stepLabel(step)}
                          </li>
                        );
                      })}
                    </ol>
                  </div>
                  <Form method="post">
                    <input type="hidden" name="intent" value="delete-funnel" />
                    <input type="hidden" name="funnel" value={funnel.id} />
                    <Button
                      type="submit"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Delete the ${funnel.name} funnel`}
                    >
                      <Trash2Icon />
                    </Button>
                  </Form>
                </li>
              );
            })}
          </ul>
        )}

        {funnels.length < max ? (
          // Keyed by the count, so the fields clear once the new funnel lands.
          <Form method="post" key={funnels.length}>
            <input type="hidden" name="intent" value="create-funnel" />
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="funnel-name">Name</FieldLabel>
                <Input id="funnel-name" name="funnel_name" placeholder="Signup" required />
              </Field>
              <Field>
                <FieldLabel htmlFor="funnel-steps">Steps</FieldLabel>
                <Textarea
                  id="funnel-steps"
                  name="funnel_steps"
                  rows={4}
                  className="font-mono text-xs"
                  placeholder={"/pricing\n/signup\nsignup"}
                  required
                />
                <FieldDescription>
                  One step per line, 2 to {MAX_STEPS}. A line starting with / is a page (* is a
                  wildcard, as in /blog/*); anything else is the name of a goal.
                </FieldDescription>
              </Field>
              {error && (
                <p role="alert" className="text-xs text-destructive">
                  {error}
                </p>
              )}
              <div className="flex justify-end">
                <Button type="submit" variant="outline">
                  Add funnel
                </Button>
              </div>
            </FieldGroup>
          </Form>
        ) : (
          <p className="text-sm text-muted-foreground">
            This site has the maximum of {max} funnels. Delete one to add another.
          </p>
        )}
      </CardContent>
    </Card>
  );
}
