import { and, asc, eq, gte, lt } from "drizzle-orm";
import { parseFilters } from "~/features/analytics/shared/filters";
import { db } from "~/platform/db/client.server";
import { annotations, segments } from "~/platform/db/schema";

/**
 * Segments and annotations: the two things an owner saves on the dashboard
 * itself. Every write is scoped by website as well as id, so an id lifted from
 * another site's page changes nothing.
 */

export const MAX_SEGMENTS = 30;
export const MAX_ANNOTATIONS_SHOWN = 100;

/** Only the filter parameters survive, in the order parseFilters reads them. */
export function segmentQuery(query: string) {
  const params = new URLSearchParams();

  for (const { key, values } of parseFilters(new URLSearchParams(query))) {
    for (const value of values) {
      params.append(key, value);
    }
  }

  return params.toString();
}

export function getSegments(wid: string) {
  return db
    .select({ id: segments.id, name: segments.name, query: segments.query })
    .from(segments)
    .where(eq(segments.website_id, wid))
    .orderBy(asc(segments.name))
    .limit(MAX_SEGMENTS);
}

export async function createSegment(wid: string, name: string, query: string) {
  await db.insert(segments).values({ website_id: wid, name, query: segmentQuery(query) });
}

export async function deleteSegment(wid: string, id: string) {
  await db.delete(segments).where(and(eq(segments.website_id, wid), eq(segments.id, id)));
}

/** The annotations inside a window, oldest first. */
export function getAnnotations(wid: string, window: { start: number; end: number }) {
  return db
    .select({ id: annotations.id, at: annotations.at, note: annotations.note })
    .from(annotations)
    .where(
      and(
        eq(annotations.website_id, wid),
        gte(annotations.at, new Date(window.start)),
        lt(annotations.at, new Date(window.end)),
      ),
    )
    .orderBy(asc(annotations.at))
    .limit(MAX_ANNOTATIONS_SHOWN);
}

export async function createAnnotation(wid: string, at: Date, note: string) {
  await db.insert(annotations).values({ website_id: wid, at, note });
}

export async function deleteAnnotation(wid: string, id: string) {
  await db.delete(annotations).where(and(eq(annotations.website_id, wid), eq(annotations.id, id)));
}
