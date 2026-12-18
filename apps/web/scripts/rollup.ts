/**
 * Builds the daily totals for every website now, instead of waiting for each
 * dashboard to start it in the background on its first render. Worth running
 * once after upgrading an install with a lot of history: it reads every event
 * once, a day at a time, and can take a while.
 *
 *   pnpm db:rollup
 *
 * Safe to run beside the server and to interrupt: progress is saved per day,
 * and a site the server is already rolling up is skipped for that day.
 */
import { asc } from "drizzle-orm";
import { rollUp } from "~/features/analytics/server/rollups.server";
import { db, reportsDb } from "~/platform/db/client.server";
import { websites } from "~/platform/db/schema";

async function main() {
  const sites = await db
    .select({ id: websites.id, name: websites.name })
    .from(websites)
    .orderBy(asc(websites.created_at));

  for (const site of sites) {
    const started = performance.now();
    const days = await rollUp(site.id, { budgetMs: Number.POSITIVE_INFINITY });

    console.log(
      `${site.name} (${site.id}): ${days} days in ${Math.round((performance.now() - started) / 1000)}s`,
    );
  }
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await Promise.all([db.$client.end(), reportsDb.$client.end()]);
  });
