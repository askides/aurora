import { Filter } from "lucide-react";
import { stepLabel } from "~/modules/funnels/steps";
import { MetricHint } from "~/shared/components/metric-hint";
import { formatNumber, formatPercent } from "~/shared/lib/format";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "~/shared/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "~/shared/ui/empty";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "~/shared/ui/tabs";
import type { FunnelReport } from "../types";

const FUNNELS_HINT =
  "Each step counts the visits that reached it after reaching the one before, in that order, within the same visit. A visit is the longest span Aurora can follow: the identifier behind it resets daily, so a funnel finished on another day counts as a drop-off. The percentage on each step is against the first step; the drop under it is against the step before.";

function FunnelChart({ funnel }: { funnel: FunnelReport }) {
  const first = funnel.counts[0]?.sessions ?? 0;

  if (first === 0) {
    return (
      <Empty className="min-h-40">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <Filter />
          </EmptyMedia>
          <EmptyTitle>No visits entered this funnel in this range</EmptyTitle>
          <EmptyDescription>
            Try a wider range, or check the first step's path or goal name.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }

  return (
    <ol className="flex flex-col gap-3 px-2 py-1">
      {funnel.steps.map((step, index) => {
        const count = funnel.counts[index]?.sessions ?? 0;
        const before = index === 0 ? count : (funnel.counts[index - 1]?.sessions ?? 0);
        const overall = first > 0 ? count / first : 0;
        const dropped = before - count;

        return (
          <li key={`${step.kind}:${step.value}:${index}`} className="flex flex-col gap-1">
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span className="min-w-0 truncate" title={step.value}>
                <span className="mr-2 num text-muted-foreground">{index + 1}.</span>
                {stepLabel(step)}
              </span>
              <span className="shrink-0 num">
                {formatNumber(count)}{" "}
                <span className="text-muted-foreground">{formatPercent(overall)}</span>
              </span>
            </div>
            <div className="h-2.5 overflow-hidden rounded-sm bg-muted">
              <div
                className="h-full rounded-sm bg-primary/70"
                style={{ width: `${(overall * 100).toFixed(1)}%` }}
              />
            </div>
            {index > 0 && dropped > 0 && (
              <span className="num text-xs text-muted-foreground">
                {formatNumber(dropped)} dropped ({formatPercent(before > 0 ? dropped / before : 0)})
              </span>
            )}
          </li>
        );
      })}
    </ol>
  );
}

/**
 * The site's funnels, one tab each. Defined in the site's settings; the panel
 * is left out entirely for a site without any.
 */
export function FunnelsPanel({ funnels }: { funnels: FunnelReport[] }) {
  if (funnels.length === 0) {
    return null;
  }

  const header = (
    <CardTitle className="flex h-7 items-center gap-1 text-sm font-medium">
      Funnels
      <MetricHint about="Funnels">{FUNNELS_HINT}</MetricHint>
    </CardTitle>
  );

  return (
    <Card className="gap-2 pb-3">
      <Tabs defaultValue={funnels[0].id}>
        <CardHeader className="items-center pb-2 [border-bottom:1px_solid_var(--border)] max-sm:grid-cols-1">
          {header}
          <CardAction className="row-span-1 self-center max-sm:col-start-1 max-sm:row-start-2 max-sm:justify-self-start">
            <TabsList variant="line" className="[--tab-underline-offset:-12px]">
              {funnels.map((funnel) => {
                return (
                  <TabsTrigger key={funnel.id} value={funnel.id}>
                    {funnel.name}
                  </TabsTrigger>
                );
              })}
            </TabsList>
          </CardAction>
        </CardHeader>
        {funnels.map((funnel) => {
          return (
            <TabsContent key={funnel.id} value={funnel.id}>
              <CardContent className="px-2 pt-2">
                <FunnelChart funnel={funnel} />
              </CardContent>
            </TabsContent>
          );
        })}
      </Tabs>
    </Card>
  );
}
