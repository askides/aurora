import { DownloadIcon } from "lucide-react";
import { useEffect, useMemo } from "react";
import { useNavigation, useSearchParams } from "react-router";
import { DAILY_VISITORS_HINT } from "~/shared/components/metric-hint";
import {
  durationChange,
  formatCompactNumber,
  formatDuration,
  formatPercent,
  NO_DATA,
  pointChange,
  type Trend,
  trend,
} from "~/shared/lib/format";
import { cn } from "~/shared/lib/utils";
import { buttonVariants } from "~/shared/ui/button";
import type { ChartMetric } from "../chart";
import {
  addFilter,
  clearFilters,
  type DimensionFilter,
  type FilterKey,
  removeFilter,
} from "../filters";
import type { RangeSelection } from "../range";
import { bucketsWithin, canonicalTimeZone, isValidTimeZone } from "../timezone";
import type {
  Breakdowns,
  CustomEventRow,
  FunnelReport,
  PropertyBreakdown,
  Statistics,
  TimeseriesPoint,
} from "../types";
import type { AnnotationItem } from "./annotations";
import { BreakdownPanel, type OnFilter } from "./breakdown-panel";
import { FilterBar } from "./filter-bar";
import { FunnelsPanel } from "./funnels-panel";
import { GoalsPanel } from "./goals-panel";
import { BAR_BASIS_HINT } from "./panel";
import { RangePicker } from "./range-picker";
import { type SegmentItem, SegmentsMenu } from "./segments-menu";
import { StatCard } from "./stat-card";
import { TimeseriesChart } from "./timeseries-chart";
import { TimezonePicker } from "./timezone-picker";

/**
 * Exactly what `loadDashboard` returns.
 *
 * `breakdowns` is the shared `Breakdowns` rather than a local literal of the
 * panels that happen to be drawn. The literal listed six of the twelve
 * dimensions and omitted `events` entirely, and because the payload arrives as
 * an identifier rather than an object literal TypeScript never ran an
 * excess-property check over it: six panels and the whole goals list were
 * queried, paid for and serialised into the document with nothing rendering
 * them and nothing reporting it. Naming the shared type is what makes the next
 * dimension a compile error here instead of a silent drop.
 */
export type DashboardData = {
  range: string;
  /** The resolved window, in epoch milliseconds. */
  from: number;
  to: number;
  unit: "hour" | "day";
  tz: string;
  /** The dimension filters every figure below was computed under. */
  filters: DimensionFilter[];
  metric: ChartMetric;
  compare: boolean;
  stats: Statistics;
  previousStats: Statistics;
  series: TimeseriesPoint[];
  breakdowns: Breakdowns;
  events: CustomEventRow[];
  properties: PropertyBreakdown[];
  funnels: FunnelReport[];
  annotations: AnnotationItem[];
  /** Whether history imported from another tool is in these figures. */
  includesImported?: boolean;
};

/** A window with no sessions has no bounce rate, not a rate of zero over zero. */
function bounceRate(stats: Statistics) {
  return stats.sessions > 0 ? stats.bounces / stats.sessions : null;
}

/**
 * The change against the previous window, when there is one to state.
 *
 * A figure that was never measured has no change in either direction: compared
 * against a window that did measure, the difference would read as a fall to
 * zero or a rise from it, and neither of those happened.
 *
 * The comparison itself is passed in, because the three tiles that use this are
 * not the same kind of number. `trend`'s zero-baseline answer is the word
 * "New", which is right about a pageview count that had nothing before it and
 * wrong about a rate: a bounce rate that moved 0% -> 10% was labelled "New" and
 * coloured as a regression, when what happened is that it rose ten points.
 */
function changeOf(
  current: number | null,
  previous: number | null,
  as: (current: number, previous: number) => Trend,
) {
  return current === null || previous === null ? undefined : as(current, previous);
}

const SESSIONS_HINT =
  "A visit: one person's run of pageviews, ended by half an hour without another — or by midnight UTC, which starts a fresh visit because the identifier a visit is tracked by rotates then. A visit that spans midnight UTC therefore counts twice, and each half that stopped at one page counts as a bounce. Bounce rate is measured over exactly these. Average visit is not — its denominator is only the visits that reported a duration, which is a smaller and differently-selected set; the tile beside it says which.";

const BOUNCE_HINT =
  "Share of sessions that left after a single pageview. Stated against the previous window in percentage points, since the change between two rates is not itself a rate.";

const SOURCES_HINT =
  "Where visits came from, counted once each at the pageview that started them — acquisition is a fact about an arrival, not about every page read afterwards. Channel buckets the same arrivals six ways: AI assistants when the visit came from a chatbot such as ChatGPT or Perplexity (by its host, or by the utm_source tag it adds to its own links), campaign whenever the link otherwise carried utm parameters, then search, social and referral by the referring host, and direct when there was no referrer to read. 'No referrer' on the Referrers tab is that same last group plus any campaign link that arrived without one, which is why the two tabs do not add up the same way. Read Direct as 'no referrer was readable', not as 'typed the address'. A visit also starts fresh after half an hour of inactivity and again at midnight UTC, and someone who then carries on through a link inside the site opens one whose referrer is the site's own previous page — which is discarded as a self-referral. The half-hour restart keeps whatever acquired the visit it continues instead of becoming Direct, so that source is counted twice for the one visit. The midnight restart cannot: the identifier a visit is tracked by rotates then, so there is nothing left to carry it from, and those land in Direct and in 'No referrer' alongside the real arrivals. One consequence to read the Sessions column with: it counts visits that *started* inside this range, while the Sessions tile counts every visit that was active in it — so a visit already running when the range opened is counted by the tile and listed nowhere here, and these rows will always total slightly less than it. " +
  BAR_BASIS_HINT;

const PROPERTIES_HINT =
  'The props your goals were reported with, as in aurora("purchase", { props: { plan: "pro" } }). One tab per property, busiest first; each row is a value and how many events carried it, across every goal that used that property. ' +
  BAR_BASIS_HINT;

const PAGES_HINT =
  "Top counts every view of a page. Entry counts visits by the page they started on, and Exit by the last page they read inside this range, so a visit still running when the range ends counts its latest page as the exit. Clicking an entry page keeps every page of the visits that started there. " +
  BAR_BASIS_HINT;

const CAMPAIGNS_HINT =
  "The utm parameters on the link a visit arrived through, counted once per visit. Only the pageview that opened the visit is read, so a parameter picked up from a link inside the site is not an acquisition and is not counted here. Visits that carried no utm parameter are not listed at all — the absence of a campaign is not an unidentified one, and on a typical site it would be every row's worth of traffic sitting in a single row above them. What share of visits arrived through a campaign is the Campaign row under Sources, where it has a denominator. Like the Sources card, the Sessions column here counts visits that started inside this range rather than every visit active in it, so it does not reconcile with the Sessions tile. " +
  BAR_BASIS_HINT;

const DURATION_HINT =
  "Time on page summed within a visit, then averaged across the visits that reported one — a five-page visit counts once. Only a page whose unload beacon arrives is timed, and that beacon is refused by many content blockers and never sent for a tab the system closes, so the visits behind this average are a subset of the visits counted beside it — and a subset that under-represents the ones which ended abruptly. Within a visit it is the same gap one step down: a visit that timed two of its five pages contributes two pages of time and still counts once. Stated against the previous window as a difference in time, not a percentage of it.";

const SCROLL_HINT =
  "How far down the page visitors got, on average: each pageview counts its deepest point as a share of the page's height, and a page that fits on screen counts as read to the bottom. Reported by the same beacon as visit time, so it has the same gaps — views whose beacon was blocked or never sent are left out rather than counted as zero. Filter by a page to see how far that one is read.";

const NO_SCROLL_HINT =
  "No pageview in this window reported a scroll depth. Pages tracked by a script older than this feature, or whose beacons are blocked, have none.";

const NO_DURATION_HINT =
  "No pageview in this window reported how long it stayed open, so there is no average to show. That is not the same as an average of zero.";

export function AnalyticsDashboard({
  data,
  exportPath,
  segments,
  editable = segments !== undefined,
}: {
  data: DashboardData;
  /** The site's saved segments; absent on the public dashboard. */
  segments?: SegmentItem[];
  /** Whether segments and notes can be saved here: admins and the owner only. */
  editable?: boolean;
  /** Where the CSV of this view is served; the current query string is added. */
  exportPath?: string;
}) {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigation = useNavigation();

  // Bucketing is timezone-sensitive and the server can't know the visitor's
  // zone, so the first client render pins it into the URL.
  useEffect(() => {
    if (searchParams.has("tz")) {
      return;
    }

    // Canonicalised before it goes into the URL: a host whose TZ is a pre-2018
    // name hands one straight back here, and Postgres has no such zone — left
    // as it arrived it would come back to the loader as a 400 on every
    // navigation. Still validated afterwards, so a name neither table knows
    // leaves the dashboard on its UTC default instead of looping through it.
    const tz = canonicalTimeZone(Intl.DateTimeFormat().resolvedOptions().timeZone);

    if (!tz || !isValidTimeZone(tz)) {
      return;
    }

    setSearchParams(
      (prev) => {
        prev.set("tz", tz);

        return prev;
      },
      { replace: true, preventScrollReset: true },
    );
  }, [searchParams, setSearchParams]);

  // The window is a pair of instants either way, so re-grouping it in another
  // zone is only a matter of relabelling the buckets.
  const onTimeZoneChange = (tz: string) => {
    setSearchParams(
      (prev) => {
        prev.set("tz", tz);

        return prev;
      },
      { preventScrollReset: true },
    );
  };

  // A preset and a pinned window are the same filter, so whichever one is
  // chosen clears the other: the URL never carries both.
  const onRangeChange = (selection: RangeSelection) => {
    setSearchParams(
      (prev) => {
        if ("range" in selection) {
          prev.set("range", selection.range);
          prev.delete("from");
          prev.delete("to");
        } else {
          prev.set("from", String(selection.from));
          prev.set("to", String(selection.to));
          prev.delete("range");
        }

        return prev;
      },
      { preventScrollReset: true },
    );
  };

  // Filters are navigations too: they live in the URL so a filtered view can be
  // bookmarked or shared, and the loader reads them from there.
  const onFilter: OnFilter = (key, values) => {
    setSearchParams(
      (prev) => {
        for (const value of values) {
          addFilter(prev, key, value);
        }

        return prev;
      },
      { preventScrollReset: true },
    );
  };

  const onRemoveFilter = (key: FilterKey) => {
    setSearchParams(
      (prev) => {
        return removeFilter(prev, key);
      },
      { preventScrollReset: true },
    );
  };

  const onMetricChange = (metric: ChartMetric) => {
    setSearchParams(
      (prev) => {
        prev.set("metric", metric);

        return prev;
      },
      { preventScrollReset: true },
    );
  };

  const onCompareChange = (compare: boolean) => {
    setSearchParams(
      (prev) => {
        if (compare) {
          prev.set("compare", "previous");
        } else {
          prev.delete("compare");
        }

        return prev;
      },
      { preventScrollReset: true },
    );
  };

  const onClearFilters = () => {
    setSearchParams(
      (prev) => {
        return clearFilters(prev);
      },
      { preventScrollReset: true },
    );
  };

  const { stats, previousStats, breakdowns } = data;
  const rate = bounceRate(stats);

  // `to` is exclusive and the padding the query generates is not, so the last
  // bucket of a whole-day range is one the window stops at rather than one it
  // contains — always empty, and never asked for.
  const series = useMemo(() => {
    return bucketsWithin(data.series, data.to, data.tz);
  }, [data.series, data.to, data.tz]);

  // Every filter is a navigation, and the panels keep the previous window's
  // figures on screen until the loader answers. Dimming them says the numbers
  // are the old ones rather than letting a changed range look like it did
  // nothing at all.
  const pending = navigation.state === "loading";

  return (
    <div className="flex flex-col gap-5">
      {/* Wraps: on a phone the two groups do not fit on one line. */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <RangePicker
          range={data.range}
          from={data.from}
          to={data.to}
          tz={data.tz}
          onChange={onRangeChange}
        />

        <div className="flex flex-wrap items-center gap-2">
          {segments && (
            <SegmentsMenu segments={segments} filters={data.filters} editable={editable} />
          )}
          {exportPath && (
            // A plain download link: the CSV is computed from the same query
            // string the page was, so it holds exactly what is on screen.
            <a
              href={`${exportPath}?${searchParams.toString()}`}
              download
              className={buttonVariants({ variant: "ghost", size: "sm" })}
            >
              <DownloadIcon />
              Export CSV
            </a>
          )}
          <TimezonePicker value={data.tz} onChange={onTimeZoneChange} />
        </div>
      </div>

      <FilterBar filters={data.filters} onRemove={onRemoveFilter} onClear={onClearFilters} />

      {data.includesImported && (
        <p className="-mt-2 text-xs text-muted-foreground">
          Includes history imported from another tool. Filters, hourly charts and every panel but
          top pages and referrers show tracked data only.
        </p>
      )}

      <div
        aria-busy={pending}
        className={cn("flex flex-col gap-5 transition-opacity", pending && "opacity-60")}
      >
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-6">
          <StatCard
            label="Pageviews"
            value={formatCompactNumber(stats.visits)}
            trend={trend(stats.visits, previousStats.visits)}
          />
          {/* Not "Visitors". The identifier behind this count rotates at UTC
              midnight, so the figure is the sum of the window's daily uniques
              and grows with the window rather than with the audience. */}
          <StatCard
            label="Daily Visitors"
            value={formatCompactNumber(stats.uniqueVisits)}
            trend={trend(stats.uniqueVisits, previousStats.uniqueVisits)}
            hint={DAILY_VISITORS_HINT}
          />
          {/* The half-hour rule is not the only one that ends a visit: the
              session lookup is keyed on visitor_id, and that id is an HMAC over
              the UTC date, so at 00:00 UTC ingest finds no prior event and
              opens a new session with is_a_bounce set. The hint has to say so —
              00:00 UTC is 20:00 US Eastern, inside the evening peak. */}
          <StatCard
            label="Sessions"
            value={formatCompactNumber(stats.sessions)}
            trend={trend(stats.sessions, previousStats.sessions)}
            hint={SESSIONS_HINT}
          />
          <StatCard
            label="Bounce rate"
            value={rate === null ? NO_DATA : formatPercent(rate)}
            trend={changeOf(rate, bounceRate(previousStats), pointChange)}
            invertTrend
            hint={BOUNCE_HINT}
          />
          <StatCard
            label="Avg. visit"
            value={formatDuration(stats.avgDuration)}
            trend={changeOf(stats.avgDuration, previousStats.avgDuration, durationChange)}
            hint={stats.avgDuration === null ? NO_DURATION_HINT : DURATION_HINT}
          />
          <StatCard
            label="Scroll depth"
            value={stats.avgScroll === null ? NO_DATA : formatPercent(stats.avgScroll, 0)}
            trend={changeOf(stats.avgScroll, previousStats.avgScroll, pointChange)}
            hint={stats.avgScroll === null ? NO_SCROLL_HINT : SCROLL_HINT}
          />
        </div>

        <TimeseriesChart
          data={series}
          unit={data.unit}
          metric={data.metric}
          compare={data.compare}
          onMetricChange={onMetricChange}
          onCompareChange={onCompareChange}
          annotations={data.annotations}
          tz={data.tz}
          editable={editable}
        />

        <div className="grid gap-4 lg:grid-cols-2">
          {/* Top pages count views; entry and exit pages count visits, once
              each, at the page they started or ended on. The column header
              follows each tab's own unit. */}
          <BreakdownPanel
            onFilter={onFilter}
            title="Pages"
            hint={PAGES_HINT}
            tabs={[
              {
                value: "pages",
                label: "Top",
                column: "Page",
                kind: "page",
                filter: "page",
                ...breakdowns.pages,
              },
              {
                value: "entry-pages",
                label: "Entry",
                column: "Page",
                kind: "page",
                filter: "entry_page",
                ...breakdowns.entryPages,
              },
              {
                value: "exit-pages",
                label: "Exit",
                kind: "page",
                column: "Page",
                // No filter: "ended here" needs the whole visit before it can
                // be answered, which a row predicate cannot ask, and filtering
                // by the page instead would answer a different question.
                ...breakdowns.exitPages,
              },
            ]}
          />
          {/* An acquisition report, which it was not until the two dimensions
              behind it were scoped to `is_new_session`. Grouped over every
              pageview they answered close to the opposite of the truth:
              referrer_host is null on every pageview after the first in a visit
              — the tracker reads document.referrer once per document, ingest
              nulls self-referrals — and channel is resolved per event off that
              same referrer, so pageviews 2..N were classified `direct`. A site
              whose visitors all arrived from one search engine and read five
              pages reported that engine at 100 and Direct at 400.

              Channel leads because it is the answer with no hole in it: every
              arrival lands in exactly one of six buckets, where a third of the
              referrer list is the visits that arrived without one and can never
              be attributed further. Both tabs count sessions, and the column
              header they share says so. */}
          <BreakdownPanel
            onFilter={onFilter}
            title="Sources"
            hint={SOURCES_HINT}
            tabs={[
              {
                value: "channels",
                label: "Channel",
                kind: "channel",
                filter: "channel",
                ...breakdowns.channels,
              },
              {
                value: "referrers",
                label: "Referrer",
                kind: "referrer",
                filter: "referrer",
                ...breakdowns.referrers,
              },
            ]}
          />
          <BreakdownPanel
            onFilter={onFilter}
            title="Devices"
            hint={BAR_BASIS_HINT}
            tabs={[
              {
                value: "device",
                label: "Device",
                kind: "device",
                filter: "device",
                ...breakdowns.devices,
              },
              {
                value: "browser",
                label: "Browser",
                kind: "browser",
                filter: "browser",
                ...breakdowns.browsers,
              },
              { value: "os", label: "OS", kind: "os", filter: "os", ...breakdowns.os },
            ]}
          />
          {/* Country and language are two answers, not one. This panel was fed
              the locale breakdown under the name `countries` until the schema
              gave it real edge-header geography; they disagree often, and the
              pair of them is the point. */}
          <BreakdownPanel
            onFilter={onFilter}
            title="Countries"
            hint={BAR_BASIS_HINT}
            tabs={[
              {
                value: "countries",
                label: "Country",
                kind: "country",
                filter: "country",
                ...breakdowns.countries,
              },
            ]}
          />
          <BreakdownPanel
            onFilter={onFilter}
            title="Languages"
            hint={BAR_BASIS_HINT}
            tabs={[
              {
                value: "locales",
                label: "Language",
                kind: "locale",
                filter: "locale",
                ...breakdowns.locales,
              },
            ]}
          />
          {/* Five dimensions, one card: campaign parameters are read together —
              which source, through which medium, for which campaign — and five
              cards of mostly-empty lists would bury the four panels above.
              Acquisition like the Sources card, so these count sessions too.

              Every tab here is scoped to the arrivals that carried the
              parameter it lists (BREAKDOWN_SCOPES, `empty: "omitted"`). The
              ones that carried none used to coalesce into a row labelled
              "Unknown" — on a normal site, nearly all of the traffic, sorted
              first, drawn as the bar every real campaign's share was measured
              against, with the site's whole audience in its Daily visitors
              column under a card headed Campaigns. */}
          <BreakdownPanel
            onFilter={onFilter}
            title="Campaigns"
            hint={CAMPAIGNS_HINT}
            tabs={[
              {
                value: "utm-source",
                filter: "utm_source",
                label: "Source",
                kind: "campaign",
                ...breakdowns.utmSources,
              },
              {
                value: "utm-medium",
                filter: "utm_medium",
                label: "Medium",
                kind: "campaign",
                ...breakdowns.utmMediums,
              },
              {
                value: "utm-campaign",
                filter: "utm_campaign",
                label: "Campaign",
                kind: "campaign",
                ...breakdowns.utmCampaigns,
              },
              {
                value: "utm-term",
                filter: "utm_term",
                label: "Term",
                kind: "campaign",
                ...breakdowns.utmTerms,
              },
              {
                value: "utm-content",
                filter: "utm_content",
                label: "Content",
                kind: "campaign",
                ...breakdowns.utmContents,
              },
            ]}
          />
          {/* Full width: its rows carry a line of revenue per currency, which
              the half-width cards have no room for. */}
          <div className="lg:col-span-2">
            <GoalsPanel rows={data.events} />
          </div>
          {data.funnels.length > 0 && (
            <div className="lg:col-span-2">
              <FunnelsPanel funnels={data.funnels} />
            </div>
          )}
          {/* Full width like the goals, and only once some event carried a
              prop: a card that can only ever say "none" is noise on sites that
              never pass any. One tab per key, values counted in events. */}
          {data.properties.length > 0 && (
            <div className="lg:col-span-2">
              <BreakdownPanel
                title="Properties"
                hint={PROPERTIES_HINT}
                tabs={data.properties.map(({ key, ...breakdown }) => {
                  return {
                    value: `prop-${key}`,
                    label: key,
                    column: "Value",
                    kind: "property",
                    ...breakdown,
                  };
                })}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
