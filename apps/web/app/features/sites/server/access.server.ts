import { getCurrentUser } from "~/features/auth/server/session.server";
import { roleOn } from "~/features/sites/server/members.server";
import { getSharedWebsite, getWebsite } from "~/features/sites/server/queries.server";
import { canAct, type SiteRole } from "~/features/sites/shared/roles";

/**
 * The site a share link opens. A link that is unknown, replaced or switched
 * off is a 404 either way, so it says nothing about whether the site exists.
 */
export async function requireSharedWebsite(token: string) {
  const website = await getSharedWebsite(token);

  if (!website) {
    throw new Response("Not found", { status: 404 });
  }

  return website;
}

/** Metric data by site id is readable by the owner and the site's members. */
export async function requireWebsiteAccess(request: Request, wid: string) {
  const website = await getWebsite(wid);

  if (!website) {
    throw new Response("Not found", { status: 404 });
  }

  const user = await getCurrentUser(request);

  if (!user) {
    throw new Response("Unauthenticated", { status: 401 });
  }

  if (!canAct(await roleOn(user.id, website), "viewer")) {
    throw new Response("Unauthorized", { status: 403 });
  }

  return website;
}

/**
 * The site and the role `userId` holds on it, when that role is at least
 * `needed`; a 403 otherwise. Viewers read, admins change settings and members,
 * and only the owner deletes or hands over the site.
 */
export async function requireWebsiteRole(userId: string, wid: string, needed: SiteRole) {
  const website = await getWebsite(wid);

  if (!website) {
    throw new Response("Not found", { status: 404 });
  }

  const role = await roleOn(userId, website);

  if (!canAct(role, needed)) {
    throw new Response("Unauthorized", { status: 403 });
  }

  return { website, role: role! };
}
