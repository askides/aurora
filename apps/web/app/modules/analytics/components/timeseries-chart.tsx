import { ChartArea } from "lucide-react";
import { useId, useMemo } from "react";
import { Area, AreaChart, CartesianGrid, Line, ReferenceLine, XAxis, YAxis } from "recharts";
import { MetricHint } from "~/shared/components/metric-hint";
import {
  formatBucket,
  formatBucketLong,
  formatBucketWithDay,
  formatCompactNumber,
  formatNumber,
} from "~/shared/lib/format";
import { cn } from "~/shared/lib/utils";
import { Button } from "~/shared/ui/button";
import { ButtonGroup } from "~/shared/ui/button-group";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "~/shared/ui/card";
import {
  type ChartConfig,
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from "~/shared/ui/chart";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "~/shared/ui/empty";
import { CHART_METRICS, type ChartMetric } from "../chart";
import type { TimeseriesPoint } from "../types";
import {
  AddAnnotation,
  type AnnotationItem,
  AnnotationList,
  annotationBucket,
} from "./annotations";

function chartConfigFor(metric: ChartMetric) {
  return {
    count: { label: CHART_METRICS[metric].label, color: "var(--color-chart-1)" },
    previous: { label: "Previous period", color: "var(--muted-foreground)" },
  } satisfies ChartConfig;
}

const METRIC_ORDER = Object.keys(CHART_METRICS) as ChartMetric[];

/** Chart and empty state share this so the card keeps its size either way. */
const BODY_HEIGHT = "h-[240px] md:h-[300px]";

const BUCKET_HINT =
  "The presets are rolling windows that do not begin on the hour or the day they are bucketed by, so the first and last columns cover part of a bucket rather than all of one. A low bar at either end may be the edge of the window rather than a dip in traffic; the same applies to the peak, which is read off these buckets.";

/**
 * The axis labels, with the day attached to any that would otherwise repeat.
 *
 * A 24 hour preset pads to 25 hourly buckets — `date_trunc('hour', now - 24h)`
 * through `date_trunc('hour', now)` — so its first and last are the same hour
 * of the clock and the axis drew "2 PM" at both ends, one hour of real traffic
 * split between them. Only the tooltip carried the date that told them apart.
 * Qualifying just the repeats keeps every unambiguous window as short as it was.
 */
function useBucketLabels(data: TimeseriesPoint[], unit: "hour" | "day") {
  return useMemo(() => {
    const labels = new Map<string, string>();

    if (unit === "day") {
      for (const point of data) {
        labels.set(point.timeseries, formatBucket(point.timeseries, "day"));
      }

      return labels;
    }

    const seen = new Map<string, number>();

    for (const point of data) {
      const hour = formatBucket(point.timeseries, "hour");

      seen.set(hour, (seen.get(hour) ?? 0) + 1);
    }

    for (const point of data) {
      const hour = formatBucket(point.timeseries, "hour");

      labels.set(
        point.timeseries,
        (seen.get(hour) ?? 0) > 1 ? formatBucketWithDay(point.timeseries) : hour,
      );
    }

    return labels;
  }, [data, unit]);
}

export function TimeseriesChart({
  data,
  unit,
  metric = "pageviews",
  compare = false,
  onMetricChange,
  onCompareChange,
  annotations = [],
  tz = "UTC",
  editable = false,
}: {
  annotations?: AnnotationItem[];
  tz?: string;
  /** Whether notes can be added and removed: the owner's view, not the public one. */
  editable?: boolean;
  data: TimeseriesPoint[];
  unit: "hour" | "day";
  metric?: ChartMetric;
  compare?: boolean;
  onMetricChange?: (metric: ChartMetric) => void;
  onCompareChange?: (compare: boolean) => void;
}) {
  const { label: metricLabel, noun } = CHART_METRICS[metric];

  // Only marks whose bucket is drawn: a note in the trimmed trailing bucket
  // would otherwise ask Recharts for an x it does not have.
  const drawn = new Set(
    data.map((point) => {
      return point.timeseries;
    }),
  );

  const marks = annotations
    .map((item, index) => {
      return { index, x: annotationBucket(item.at, tz, unit) };
    })
    .filter((mark) => {
      return drawn.has(mark.x);
    });

  const chartConfig = chartConfigFor(metric);
  // Two charts can share a page, and a shared gradient id would make the second
  // one paint with the first one's fill.
  const gradientId = `aurora-curtain-${useId().replace(/:/g, "")}`;

  const peak = data.reduce((max, point) => {
    return Math.max(max, point.count);
  }, 0);

  const labels = useBucketLabels(data, unit);

  // `accessibilityLayer` makes Recharts emit `role="application"` with
  // `tabindex="0"`, so the chart is a keyboard stop whose accessible name would
  // otherwise be computed from its own contents — the axis ticks run together
  // as "Jul 5Jul 605101520". The keyboard navigation is worth keeping; the name
  // has to be stated.
  const label =
    data.length === 0
      ? `${metricLabel} chart, no data in this range`
      : `${metricLabel} per ${unit}, ${formatBucketLong(data[0].timeseries, unit)} to ${formatBucketLong(
          data[data.length - 1].timeseries,
          unit,
        )}, peak ${formatNumber(peak)}`;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-1 text-sm font-medium">
          {metricLabel}
          <MetricHint about={`${metricLabel} over time`}>{BUCKET_HINT}</MetricHint>
        </CardTitle>
        <CardDescription className="text-xs">
          {unit === "hour" ? "Hourly" : "Daily"}
          {compare ? ", against the previous period (dashed)" : ""}
        </CardDescription>
        <CardAction className="flex flex-wrap items-center justify-end gap-x-4 gap-y-2 text-right">
          {onMetricChange && (
            <ButtonGroup aria-label="Chart metric">
              {METRIC_ORDER.map((key) => {
                const active = key === metric;

                return (
                  <Button
                    key={key}
                    size="xs"
                    variant={active ? "secondary" : "ghost"}
                    aria-pressed={active}
                    onClick={() => {
                      return onMetricChange(key);
                    }}
                  >
                    {CHART_METRICS[key].label}
                  </Button>
                );
              })}
            </ButtonGroup>
          )}
          {editable && <AddAnnotation tz={tz} />}
          {onCompareChange && (
            <Button
              size="xs"
              variant={compare ? "secondary" : "ghost"}
              aria-pressed={compare}
              onClick={() => {
                return onCompareChange(!compare);
              }}
            >
              Compare
            </Button>
          )}
          <div>
            <div className="text-eyebrow text-muted-foreground">Peak</div>
            <div className="num text-sm font-medium">{formatCompactNumber(peak)}</div>
          </div>
        </CardAction>
      </CardHeader>
      <CardContent>
        {peak === 0 ? (
          <Empty className={BODY_HEIGHT}>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <ChartArea />
              </EmptyMedia>
              <EmptyTitle>No {noun} in this range</EmptyTitle>
              <EmptyDescription>
                If the site is live, the tracking snippet may not be installed yet.
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <ChartContainer config={chartConfig} className={cn("aspect-auto w-full", BODY_HEIGHT)}>
            <AreaChart
              accessibilityLayer
              aria-label={label}
              data={data}
              margin={{ top: 8, right: 4, left: 0, bottom: 0 }}
            >
              <defs>
                {/*
                 * The signature: the aurora spectrum fading into the surface,
                 * the way the band sits over the horizon in the logo. The stop
                 * opacities are the fade, so the area is drawn at full opacity
                 * rather than Recharts' 0.6 default.
                 */}
                <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--color-chart-2)" stopOpacity={0.38} />
                  <stop offset="45%" stopColor="var(--color-chart-1)" stopOpacity={0.2} />
                  <stop offset="100%" stopColor="var(--color-chart-1)" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid vertical={false} strokeDasharray="3 3" />
              <XAxis
                dataKey="timeseries"
                tickLine={false}
                axisLine={false}
                tickMargin={8}
                minTickGap={24}
                fontSize={11}
                tickFormatter={(value) => {
                  return labels.get(String(value)) ?? formatBucket(String(value), unit);
                }}
              />
              <YAxis
                width={40}
                tickLine={false}
                axisLine={false}
                fontSize={11}
                allowDecimals={false}
                domain={[0, "auto"]}
                tickFormatter={formatCompactNumber}
              />
              <ChartTooltip
                content={
                  <ChartTooltipContent
                    indicator="line"
                    labelFormatter={(value) => {
                      return formatBucketLong(String(value), unit);
                    }}
                  />
                }
              />
              {marks.map((mark) => {
                return (
                  <ReferenceLine
                    key={mark.index}
                    x={mark.x}
                    stroke="var(--muted-foreground)"
                    strokeDasharray="2 3"
                    label={{
                      value: String(mark.index + 1),
                      position: "insideTopLeft",
                      fontSize: 10,
                      fill: "var(--muted-foreground)",
                    }}
                  />
                );
              })}
              {compare && (
                // Drawn first and without a fill so the current window stays
                // the shape the eye reads; dashed and muted so the two cannot
                // be mistaken for each other in grayscale either.
                <Line
                  dataKey="previous"
                  type="monotone"
                  stroke="var(--muted-foreground)"
                  strokeWidth={1.25}
                  strokeDasharray="4 4"
                  dot={false}
                  activeDot={{ r: 2.5 }}
                  isAnimationActive={false}
                />
              )}
              <Area
                dataKey="count"
                type="monotone"
                stroke="var(--color-chart-1)"
                strokeWidth={1.75}
                fill={`url(#${gradientId})`}
                fillOpacity={1}
                dot={false}
                activeDot={{ r: 3 }}
              />
            </AreaChart>
          </ChartContainer>
        )}
        <AnnotationList annotations={annotations} tz={tz} editable={editable} />
      </CardContent>
    </Card>
  );
}
