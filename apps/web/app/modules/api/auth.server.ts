import { getWebsite } from "~/modules/websites/queries.server";
import { userForKey } from "./keys.server";

/** A JSON error the API answers with; thrown so a loader can stop at the first one. */
export function apiError(status: number, message: string) {
  return Response.json({ error: message }, { status, headers: { "Cache-Control": "no-store" } });
}

/** The user behind `Authorization: Bearer <key>`, or a 401. */
export async function requireApiUser(request: Request) {
  const header = request.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(\S+)$/i.exec(header);
  const user = match ? await userForKey(match[1]) : null;

  if (!user) {
    throw apiError(401, "Missing or invalid API key. Send it as: Authorization: Bearer <key>");
  }

  return user;
}

/**
 * A site the key's owner owns. 404 for a site that exists but is someone
 * else's too, so a key cannot be used to discover other people's site ids.
 */
export async function requireApiWebsite(uid: string, wid: string | undefined) {
  const website = wid ? await getWebsite(wid) : null;

  if (!website || website.user_id !== uid) {
    throw apiError(404, "No such site.");
  }

  return website;
}
