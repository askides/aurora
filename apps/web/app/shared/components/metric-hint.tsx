import { InfoIcon } from "lucide-react";
import { cn } from "~/shared/lib/utils";
import { Popover, PopoverContent, PopoverTrigger } from "~/shared/ui/popover";

/**
 * Why the label says "Daily visitors" and not "Visitors": `visitor_id` is an
 * HMAC whose message starts with the UTC date, so no id outlives its day and
 * the count over a range is a sum of daily uniques.
 */
export const DAILY_VISITORS_HINT =
  "Unique visitors per day, added up over the range. The cookie-free identifier resets at midnight UTC, so someone who visits on three days counts three times.";

/** The long version of every hint; see docs/how-aurora-counts.md. */
export const COUNTING_DOCS_URL =
  "https://github.com/askides/aurora/blob/main/docs/how-aurora-counts.md";

/**
 * The affordance those explanations hang off, so they all look and read alike.
 *
 * A Popover rather than a Tooltip. Base UI's tooltip trigger registers exactly
 * two interactions — hover with `mouseOnly: true`, and focus that bails unless
 * the target matches `:focus-visible` — so tapping one on a phone opens
 * nothing. Seventeen of these are drawn on a populated dashboard, and every
 * explanation the dashboard owes its reader was unreachable on touch. The
 * popover keeps the hover behaviour on a pointer (`openOnHover`) and adds the
 * press that makes it work everywhere else.
 *
 * `about` names the metric. All seventeen buttons previously answered to the
 * same "How this is measured", so a screen reader's button rotor listed
 * seventeen identical entries and the only way to tell them apart was reading
 * order.
 */
export function MetricHint({
  about,
  children,
  className,
}: {
  about: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <Popover>
      <PopoverTrigger
        openOnHover
        type="button"
        aria-label={`${about}: how this is measured`}
        className={cn(
          "rounded-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50",
          className,
        )}
      >
        <InfoIcon className="size-3.5" />
      </PopoverTrigger>
      <PopoverContent className="w-72 text-xs">
        {children}{" "}
        <a
          href={COUNTING_DOCS_URL}
          target="_blank"
          rel="noreferrer noopener"
          className="whitespace-nowrap underline underline-offset-4 hover:text-foreground"
        >
          How Aurora counts
        </a>
      </PopoverContent>
    </Popover>
  );
}
