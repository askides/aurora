import { and, asc, eq } from "drizzle-orm";
import type { FunnelStep } from "~/features/funnels/shared/steps";
import { db } from "~/platform/db/client.server";
import { funnels } from "~/platform/db/schema";

/** More than a dashboard can usefully show at once, and each is a query. */
export const MAX_FUNNELS = 10;

export function getFunnels(wid: string) {
  return db
    .select()
    .from(funnels)
    .where(eq(funnels.website_id, wid))
    .orderBy(asc(funnels.created_at))
    .limit(MAX_FUNNELS);
}

export async function createFunnel(wid: string, name: string, steps: FunnelStep[]) {
  const [funnel] = await db.insert(funnels).values({ website_id: wid, name, steps }).returning();

  return funnel;
}

/** Scoped by website as well as id, so a funnel id from another site deletes nothing. */
export async function deleteFunnel(wid: string, id: string) {
  await db.delete(funnels).where(and(eq(funnels.website_id, wid), eq(funnels.id, id)));
}
