import { sql } from "drizzle-orm";
import { db } from "~/platform/db/client.server";

/** Long enough for a busy database, short enough for a probe that runs every few seconds. */
const TIMEOUT_MS = 3000;

/**
 * Whether the database answers. Never throws: a probe wants a yes or a no, and
 * the reason belongs in the server's log, not in a response anyone can read.
 */
export async function databaseAnswers(): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined;

  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`no answer in ${TIMEOUT_MS}ms`));
    }, TIMEOUT_MS);
  });

  try {
    await Promise.race([db.execute(sql`select 1`), timeout]);

    return true;
  } catch (error) {
    console.error("[health] database check failed", error);

    return false;
  } finally {
    clearTimeout(timer);
  }
}
