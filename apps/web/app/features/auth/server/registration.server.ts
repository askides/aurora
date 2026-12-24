import { db } from "~/platform/db/client.server";
import { users } from "~/platform/db/schema";

/** `AURORA_DISABLE_SIGNUP=true` closes registration. Read per call, so tests can flip it. */
export function signupIsDisabled() {
  return /^(?:1|true|yes|on)$/i.test((process.env.AURORA_DISABLE_SIGNUP ?? "").trim());
}

async function hasAnyUser() {
  const rows = await db.select({ id: users.id }).from(users).limit(1);

  return rows.length > 0;
}

/** The token of the invite a `redirectTo` leads back to, if that is where it leads. */
function inviteToken(redirectTo: string) {
  return /^\/invite\/(?<token>[\w-]+)$/.exec(redirectTo)?.groups?.token ?? null;
}

/**
 * Whether someone arriving at /signup, on their way to `redirectTo`, may create
 * an account.
 *
 * Registration is open unless the operator closes it. Closed still leaves two
 * doors, because without them a closed instance could not be set up or shared:
 *
 * - the first account, on an instance that has none yet;
 * - someone holding a live invite to a site, which only an owner or admin of
 *   that site can have made.
 *
 * `inviteIsLive` is passed in because invites belong to the sites feature,
 * which comes after auth and so cannot be imported from here.
 */
export async function maySignUp(
  redirectTo: string,
  inviteIsLive: (token: string) => Promise<boolean>,
) {
  if (!signupIsDisabled()) {
    return true;
  }

  if (!(await hasAnyUser())) {
    return true;
  }

  const token = inviteToken(redirectTo);

  return token !== null && (await inviteIsLive(token));
}
