import { getCurrentUser } from "~/features/auth/server/session.server";
import { roleOn } from "~/features/sites/server/members.server";
import { getWebsite } from "~/features/sites/server/queries.server";
import { canAct, type SiteRole } from "~/features/sites/shared/roles";

/**
 * Metric data is readable by the owner and the site's members, or by anyone
 * when the website is marked public.
 */
export async function requireWebsiteAccess(request: Request, wid: string) {
  const website = await getWebsite(wid);

  if (!website) {
    throw new Response("Not found", { status: 404 });
  }

  if (website.is_public) {
    return website;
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
