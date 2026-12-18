import { startOfZonedDay } from "~/features/analytics/shared/timezone";
import { isZoneName } from "./queries.server";
import {
  createAnnotation,
  createSegment,
  deleteAnnotation,
  deleteSegment,
  getSegments,
  MAX_SEGMENTS,
  segmentQuery,
} from "./saved.server";

const text = (form: FormData, key: string, max: number) => {
  return String(form.get(key) ?? "")
    .trim()
    .slice(0, max);
};

/**
 * The dashboard's own writes, posted by its fetchers with an `intent`. The
 * caller has already checked the user owns the site. Answers an object the
 * fetcher can show, or null when the intent is not one of these.
 */
export async function savedAction(wid: string, form: FormData) {
  switch (form.get("intent")) {
    case "create-segment": {
      const name = text(form, "name", 80);
      const query = segmentQuery(text(form, "query", 8000));

      if (!name || !query) {
        return { error: "A segment needs a name and at least one filter." };
      }

      if ((await getSegments(wid)).length >= MAX_SEGMENTS) {
        return { error: `A site can have at most ${MAX_SEGMENTS} segments.` };
      }

      await createSegment(wid, name, query);

      return { ok: true };
    }

    case "delete-segment": {
      await deleteSegment(wid, text(form, "id", 64));

      return { ok: true };
    }

    case "create-annotation": {
      const note = text(form, "note", 280);
      const date = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text(form, "date", 10));
      const tz = text(form, "tz", 64) || "UTC";

      if (!note || !date || !isZoneName(tz)) {
        return { error: "An annotation needs a day and a note." };
      }

      // The start of that day where the dashboard is being read, so the mark
      // lands on the day the owner picked whatever zone the chart is in.
      const day = new Date(Number(date[1]), Number(date[2]) - 1, Number(date[3]));

      await createAnnotation(wid, new Date(startOfZonedDay(day, tz)), note);

      return { ok: true };
    }

    case "delete-annotation": {
      await deleteAnnotation(wid, text(form, "id", 64));

      return { ok: true };
    }

    default: {
      return null;
    }
  }
}
