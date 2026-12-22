import type { MemberRole } from "~/platform/db/schema";

/** A site's owner, or the role a member holds on it. */
export type SiteRole = "owner" | MemberRole;

const RANK: Record<SiteRole, number> = { viewer: 0, admin: 1, owner: 2 };

export const ROLE_LABELS: Record<SiteRole, string> = {
  owner: "Owner",
  admin: "Admin",
  viewer: "Viewer",
};

export const ROLE_HINTS: Record<SiteRole, string> = {
  owner: "Everything, including deleting the site and handing it over.",
  admin: "Views the dashboard and changes settings, funnels and members.",
  viewer: "Views the dashboard, exports it and reads it through the API.",
};

/** Whether `role` may do what `needed` may. */
export function canAct(role: SiteRole | null, needed: SiteRole) {
  return role !== null && RANK[role] >= RANK[needed];
}

export function isMemberRole(value: unknown): value is MemberRole {
  return value === "viewer" || value === "admin";
}
