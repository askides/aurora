import { BookmarkIcon, Trash2Icon } from "lucide-react";
import { useFetcher, useSearchParams } from "react-router";
import { clearFilters, type DimensionFilter } from "~/features/analytics/shared/filters";
import { Button } from "~/ui/primitives/button";
import { Input } from "~/ui/primitives/input";
import { Popover, PopoverContent, PopoverTrigger } from "~/ui/primitives/popover";

export type SegmentItem = { id: string; name: string; query: string };

/**
 * Saved filter sets. Applying one swaps the URL's filters for the segment's
 * and keeps everything else (range, zone, chart), so it is the same kind of
 * navigation clicking a row is. Saving stores the filters on screen.
 */
export function SegmentsMenu({
  segments,
  filters,
  editable = true,
}: {
  segments: SegmentItem[];
  filters: DimensionFilter[];
  /** False for a viewer, who can apply the site's segments but not change them. */
  editable?: boolean;
}) {
  const [searchParams, setSearchParams] = useSearchParams();
  const saver = useFetcher<{ ok?: boolean; error?: string }>();
  const remover = useFetcher();

  const apply = (query: string) => {
    setSearchParams(
      (prev) => {
        clearFilters(prev);

        for (const [key, value] of new URLSearchParams(query)) {
          prev.append(key, value);
        }

        return prev;
      },
      { preventScrollReset: true },
    );
  };

  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button variant="ghost" size="sm">
            <BookmarkIcon />
            Segments
          </Button>
        }
      />
      <PopoverContent align="end" className="w-72 p-2">
        {segments.length === 0 ? (
          <p className="px-2 py-1.5 text-xs text-muted-foreground">
            {editable
              ? "No segments yet. Filter the dashboard, then save the filters here."
              : "No segments saved for this site yet."}
          </p>
        ) : (
          <ul className="flex flex-col">
            {segments.map((segment) => {
              return (
                <li key={segment.id} className="flex items-center gap-1">
                  <Button
                    variant="ghost"
                    size="sm"
                    className="min-w-0 flex-1 justify-start truncate"
                    title={segment.query}
                    onClick={() => {
                      return apply(segment.query);
                    }}
                  >
                    {segment.name}
                  </Button>
                  {editable && (
                    <remover.Form method="post">
                      <input type="hidden" name="intent" value="delete-segment" />
                      <input type="hidden" name="id" value={segment.id} />
                      <Button
                        type="submit"
                        variant="ghost"
                        size="icon-xs"
                        aria-label={`Delete the ${segment.name} segment`}
                      >
                        <Trash2Icon />
                      </Button>
                    </remover.Form>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        {editable && filters.length > 0 && (
          <saver.Form
            method="post"
            className="mt-2 flex flex-col gap-1.5 border-t pt-2"
            key={segments.length}
          >
            <input type="hidden" name="intent" value="create-segment" />
            <input type="hidden" name="query" value={searchParams.toString()} />
            <div className="flex gap-1.5">
              <Input
                name="name"
                placeholder="Name these filters"
                aria-label="Segment name"
                className="h-7 text-xs"
                required
              />
              <Button type="submit" size="sm" disabled={saver.state !== "idle"}>
                Save
              </Button>
            </div>
            {saver.data?.error && <p className="text-xs text-destructive">{saver.data.error}</p>}
          </saver.Form>
        )}
      </PopoverContent>
    </Popover>
  );
}
