/**
 * Postgres error shapes, kept apart from db.server so that a suite that stubs
 * the database doesn't stub this too — mocking away the logic it came to test.
 */

/**
 * pg reports a unique violation as 23505, and drizzle wraps it in a
 * DrizzleQueryError, so the code is one `cause` down — two once a transaction
 * has rethrown it.
 *
 * Every caller is a place where a check-then-insert has a race in it: two
 * requests can both read "no such row" before either writes, and the constraint
 * is the only thing that sees the second one. The catch is the answer, the
 * check is only there for the better message.
 */
export function isUniqueViolation(error: unknown): boolean {
  return hasCode(error, "23505");
}

/**
 * 57014, query_canceled: what a statement past `statement_timeout` fails with,
 * which on this app means a dashboard range too large to finish in time.
 */
export function isQueryTimeout(error: unknown): boolean {
  return hasCode(error, "57014");
}

function hasCode(error: unknown, code: string): boolean {
  for (let cause = error, depth = 0; depth < 4; depth += 1) {
    if (typeof cause !== "object" || cause === null) {
      return false;
    }

    if ((cause as { code?: unknown }).code === code) {
      return true;
    }

    cause = (cause as { cause?: unknown }).cause;
  }

  return false;
}
