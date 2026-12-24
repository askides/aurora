import { createHash, randomBytes } from "node:crypto";
import { and, asc, eq, gt, sql } from "drizzle-orm";
import type { SiteRole } from "~/features/sites/shared/roles";
import { db } from "~/platform/db/client.server";
import {
  users,
  websiteInvites,
  websiteMembers,
  websites,
  type MemberRole,
  type Website,
} from "~/platform/db/schema";

export const INVITE_DAYS = 7;
export const MAX_MEMBERS = 50;

const hashToken = (token: string) => {
  return createHash("sha256").update(token).digest("hex");
};

/** The role `uid` holds on a site, or null when it is not theirs to see. */
export async function roleOn(uid: string, website: Website): Promise<SiteRole | null> {
  if (website.user_id === uid) {
    return "owner";
  }

  const [member] = await db
    .select({ role: websiteMembers.role })
    .from(websiteMembers)
    .where(and(eq(websiteMembers.website_id, website.id), eq(websiteMembers.user_id, uid)))
    .limit(1);

  return member?.role ?? null;
}

/** Every site shared with `uid`, with the role they hold on it. */
export function getSharedWebsites(uid: string) {
  return db
    .select({ website: websites, role: websiteMembers.role })
    .from(websiteMembers)
    .innerJoin(websites, eq(websites.id, websiteMembers.website_id))
    .where(eq(websiteMembers.user_id, uid))
    .orderBy(asc(websites.created_at));
}

export async function getTeam(website: Website) {
  const [owner] = await db
    .select({
      id: users.id,
      firstname: users.firstname,
      lastname: users.lastname,
      email: users.email,
    })
    .from(users)
    .where(eq(users.id, website.user_id))
    .limit(1);

  const members = await db
    .select({
      id: websiteMembers.id,
      user_id: users.id,
      firstname: users.firstname,
      lastname: users.lastname,
      email: users.email,
      role: websiteMembers.role,
    })
    .from(websiteMembers)
    .innerJoin(users, eq(users.id, websiteMembers.user_id))
    .where(eq(websiteMembers.website_id, website.id))
    .orderBy(asc(websiteMembers.created_at));

  const invites = await db
    .select({
      id: websiteInvites.id,
      label: websiteInvites.label,
      role: websiteInvites.role,
      expires_at: websiteInvites.expires_at,
    })
    .from(websiteInvites)
    .where(
      and(eq(websiteInvites.website_id, website.id), gt(websiteInvites.expires_at, sql`now()`)),
    )
    .orderBy(asc(websiteInvites.created_at));

  return { owner, members, invites };
}

/** Returns the token, which is the only time it is ever available. */
export async function createInvite(wid: string, label: string, role: MemberRole) {
  const token = randomBytes(24).toString("base64url");

  await db.insert(websiteInvites).values({
    website_id: wid,
    label,
    role,
    token_hash: hashToken(token),
    expires_at: new Date(Date.now() + INVITE_DAYS * 86_400_000),
  });

  return token;
}

export async function revokeInvite(wid: string, id: string) {
  await db
    .delete(websiteInvites)
    .where(and(eq(websiteInvites.website_id, wid), eq(websiteInvites.id, id)));
}

/** The live invite behind a token, with its site, or null. */
export async function findInvite(token: string) {
  if (token.length > 64) {
    return null;
  }

  const [row] = await db
    .select({ invite: websiteInvites, website: websites })
    .from(websiteInvites)
    .innerJoin(websites, eq(websites.id, websiteInvites.website_id))
    .where(
      and(
        eq(websiteInvites.token_hash, hashToken(token)),
        gt(websiteInvites.expires_at, sql`now()`),
      ),
    )
    .limit(1);

  return row ?? null;
}

/** Whether a token still opens an invite. */
export async function inviteIsLive(token: string) {
  return (await findInvite(token)) !== null;
}

/**
 * Spends the invite and adds `uid` to its site. Deleting the invite first, in
 * the same transaction, is what makes a token work once even when two people
 * open it at the same moment: only one delete returns the row.
 */
export async function acceptInvite(token: string, uid: string) {
  return db.transaction(async (tx) => {
    const [invite] = await tx
      .delete(websiteInvites)
      .where(
        and(
          eq(websiteInvites.token_hash, hashToken(token)),
          gt(websiteInvites.expires_at, sql`now()`),
        ),
      )
      .returning();

    if (!invite) {
      return null;
    }

    const [website] = await tx
      .select()
      .from(websites)
      .where(eq(websites.id, invite.website_id))
      .limit(1);

    // The owner opening their own link keeps being the owner.
    if (website && website.user_id !== uid) {
      await tx
        .insert(websiteMembers)
        .values({ website_id: invite.website_id, user_id: uid, role: invite.role })
        .onConflictDoUpdate({
          target: [websiteMembers.website_id, websiteMembers.user_id],
          // An invite never takes a role away from someone who already has more.
          set: {
            role: sql`case when ${websiteMembers.role} = 'admin' then 'admin' else excluded.role end`,
          },
        });
    }

    return invite.website_id;
  });
}

export function countMembers(wid: string) {
  return db.$count(websiteMembers, eq(websiteMembers.website_id, wid));
}

export async function setMemberRole(wid: string, id: string, role: MemberRole) {
  await db
    .update(websiteMembers)
    .set({ role })
    .where(and(eq(websiteMembers.website_id, wid), eq(websiteMembers.id, id)));
}

export async function removeMember(wid: string, id: string) {
  await db
    .delete(websiteMembers)
    .where(and(eq(websiteMembers.website_id, wid), eq(websiteMembers.id, id)));
}

export async function leaveWebsite(wid: string, uid: string) {
  await db
    .delete(websiteMembers)
    .where(and(eq(websiteMembers.website_id, wid), eq(websiteMembers.user_id, uid)));
}

/**
 * Makes a member the owner. The previous owner stays on as an admin, so a
 * mistaken transfer can be undone by the new owner rather than locking the
 * old one out.
 */
export async function transferWebsite(wid: string, fromUid: string, memberId: string) {
  return db.transaction(async (tx) => {
    const [member] = await tx
      .delete(websiteMembers)
      .where(and(eq(websiteMembers.website_id, wid), eq(websiteMembers.id, memberId)))
      .returning();

    if (!member) {
      return false;
    }

    await tx.update(websites).set({ user_id: member.user_id }).where(eq(websites.id, wid));
    await tx.insert(websiteMembers).values({ website_id: wid, user_id: fromUid, role: "admin" });

    return true;
  });
}
