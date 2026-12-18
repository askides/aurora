import { redirect } from "react-router";
import { isMemberRole, type SiteRole } from "~/features/sites/shared/roles";
import type { Website } from "~/platform/db/schema";
import {
  countMembers,
  createInvite,
  MAX_MEMBERS,
  removeMember,
  revokeInvite,
  setMemberRole,
  transferWebsite,
  getTeam,
} from "./members.server";

/**
 * The members card's intents, posted to the site settings route, which has
 * already checked the caller is at least an admin. Returns null for an intent
 * that is not about members, so the route can carry on with its own.
 */
export async function teamAction({
  website,
  role,
  uid,
  origin,
  formData,
}: {
  website: Website;
  role: SiteRole;
  uid: string;
  origin: string;
  formData: FormData;
}) {
  const intent = formData.get("intent");
  const member = String(formData.get("member") ?? "");

  switch (intent) {
    case "create-invite": {
      const label = String(formData.get("label") ?? "")
        .trim()
        .slice(0, 100);

      const invited = formData.get("role");

      if (!label) {
        return { error: "Say who the invitation is for." };
      }

      if (!isMemberRole(invited)) {
        return { error: "Pick a role." };
      }

      if ((await countMembers(website.id)) >= MAX_MEMBERS) {
        return { error: `A site can have at most ${MAX_MEMBERS} members.` };
      }

      const token = await createInvite(website.id, label, invited);

      return { invite: `${origin}/invite/${token}` };
    }

    case "revoke-invite": {
      await revokeInvite(website.id, String(formData.get("invite") ?? ""));

      return { ok: true };
    }

    case "set-role": {
      const next = formData.get("role");

      if (!isMemberRole(next)) {
        return { error: "Pick a role." };
      }

      await setMemberRole(website.id, member, next);

      return { ok: true };
    }

    case "remove-member": {
      const { members } = await getTeam(website);

      const removed = members.find((row) => {
        return row.id === member;
      });

      await removeMember(website.id, member);

      // Leaving a site takes away the right to see this page.
      return removed?.user_id === uid ? redirect("/") : { ok: true };
    }

    case "transfer": {
      if (role !== "owner") {
        throw new Response("Only the owner can transfer a site", { status: 403 });
      }

      if (!(await transferWebsite(website.id, uid, member))) {
        return { error: "That person is no longer a member." };
      }

      return { ok: true };
    }

    default: {
      return null;
    }
  }
}
