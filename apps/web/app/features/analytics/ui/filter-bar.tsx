import { XIcon } from "lucide-react";
import {
  type DimensionFilter,
  FILTER_LABELS,
  type FilterKey,
} from "~/features/analytics/shared/filters";
import { Button } from "~/ui/primitives/button";
import { type BreakdownKind, labelFor } from "./breakdown-panel";

/** Which panel's labelling a filter value is drawn with. */
const FILTER_KIND: Record<FilterKey, BreakdownKind> = {
  page: "page",
  entry_page: "page",
  channel: "channel",
  referrer: "referrer",
  browser: "browser",
  os: "os",
  device: "device",
  country: "country",
  locale: "locale",
  utm_source: "campaign",
  utm_medium: "campaign",
  utm_campaign: "campaign",
  utm_term: "campaign",
  utm_content: "campaign",
};

/**
 * The filters in force, one chip per dimension, each removable.
 *
 * Nothing renders without a filter: the bar only exists to say why the figures
 * under it are smaller than the site's totals.
 */
export function FilterBar({
  filters,
  onRemove,
  onClear,
}: {
  filters: DimensionFilter[];
  onRemove: (key: FilterKey) => void;
  onClear: () => void;
}) {
  if (filters.length === 0) {
    return null;
  }

  return (
    <div className="flex flex-wrap items-center gap-2" aria-label="Active filters">
      {filters.map(({ key, values }) => {
        const kind = FILTER_KIND[key];

        const shown = values
          .map((value) => {
            return labelFor(kind, value);
          })
          .join(" or ");

        return (
          <span
            key={key}
            className="inline-flex max-w-full items-center gap-1 rounded-md border bg-muted/40 py-0.5 pr-0.5 pl-2 text-xs"
          >
            <span className="text-muted-foreground">{FILTER_LABELS[key]} is</span>
            <span className="min-w-0 truncate font-medium" title={shown}>
              {shown}
            </span>
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label={`Remove the ${FILTER_LABELS[key]} filter`}
              onClick={() => {
                return onRemove(key);
              }}
            >
              <XIcon />
            </Button>
          </span>
        );
      })}

      {filters.length > 1 && (
        <Button variant="ghost" size="xs" onClick={onClear}>
          Clear all
        </Button>
      )}
    </div>
  );
}
