import { MessageSquarePlusIcon, Trash2Icon } from "lucide-react";
import { useFetcher } from "react-router";
import { zonedCalendarDay, zonedWallClock } from "~/features/analytics/shared/timezone";
import { Button } from "~/ui/primitives/button";
import { Input } from "~/ui/primitives/input";
import { Popover, PopoverContent, PopoverTrigger } from "~/ui/primitives/popover";

export type AnnotationItem = { id: string; at: number; note: string };

/**
 * The chart bucket an annotation falls in, spelled the way the series labels
 * its buckets: the wall clock in the charted zone, truncated to the bucket and
 * written as if it were UTC (see bucketAt in queries.server.ts).
 */
export function annotationBucket(at: number, tz: string, unit: "hour" | "day") {
  const wall = new Date(zonedWallClock(at, tz));

  if (unit === "day") {
    wall.setUTCHours(0, 0, 0, 0);
  } else {
    wall.setUTCMinutes(0, 0, 0);
  }

  return wall.toISOString();
}

const dayLabel = (at: number, tz: string) => {
  return new Intl.DateTimeFormat("en-US", { timeZone: tz, month: "short", day: "numeric" }).format(
    at,
  );
};

const pad = (n: number) => {
  return String(n).padStart(2, "0");
};

/** `yyyy-mm-dd` for today in the charted zone, the date input's default. */
const today = (tz: string) => {
  const day = zonedCalendarDay(Date.now(), tz);

  return `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`;
};

/** The notes under the chart, numbered to match their marks on it. */
export function AnnotationList({
  annotations,
  tz,
  editable,
}: {
  annotations: AnnotationItem[];
  tz: string;
  editable: boolean;
}) {
  const remover = useFetcher();

  if (annotations.length === 0) {
    return null;
  }

  return (
    <ol className="mt-3 flex flex-col gap-1 border-t pt-3 text-xs">
      {annotations.map((item, index) => {
        return (
          <li key={item.id} className="flex items-center gap-2">
            <span className="w-5 shrink-0 text-right num text-muted-foreground">{index + 1}</span>
            <span className="shrink-0 text-muted-foreground">{dayLabel(item.at, tz)}</span>
            <span className="min-w-0 flex-1 truncate" title={item.note}>
              {item.note}
            </span>
            {editable && (
              <remover.Form method="post">
                <input type="hidden" name="intent" value="delete-annotation" />
                <input type="hidden" name="id" value={item.id} />
                <Button
                  type="submit"
                  variant="ghost"
                  size="icon-xs"
                  aria-label={`Delete the note "${item.note}"`}
                >
                  <Trash2Icon />
                </Button>
              </remover.Form>
            )}
          </li>
        );
      })}
    </ol>
  );
}

/** Adds a note to a day, read in the zone the chart is drawn in. */
export function AddAnnotation({ tz }: { tz: string }) {
  const fetcher = useFetcher<{ ok?: boolean; error?: string }>();

  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button size="xs" variant="ghost">
            <MessageSquarePlusIcon />
            Note
          </Button>
        }
      />
      <PopoverContent align="end" className="w-72 p-3">
        <fetcher.Form method="post" className="flex flex-col gap-2" key={String(fetcher.data?.ok)}>
          <input type="hidden" name="intent" value="create-annotation" />
          <input type="hidden" name="tz" value={tz} />
          <Input type="date" name="date" defaultValue={today(tz)} aria-label="Day" required />
          <Input
            name="note"
            placeholder="Launched the new pricing page"
            aria-label="Note"
            maxLength={280}
            required
          />
          {fetcher.data?.error && <p className="text-xs text-destructive">{fetcher.data.error}</p>}
          <Button type="submit" size="sm" disabled={fetcher.state !== "idle"}>
            Add note
          </Button>
        </fetcher.Form>
      </PopoverContent>
    </Popover>
  );
}
