import { createHash, randomBytes } from "node:crypto";
import { and, asc, eq } from "drizzle-orm";
import { db } from "~/platform/db/client.server";
import { apiKeys } from "~/platform/db/schema";

/** Recognisable in a config file or a leaked log, which is what secret scanners match on. */
const KEY_PREFIX = "aur_";

export const MAX_KEYS = 20;

export function hashKey(key: string) {
  return createHash("sha256").update(key).digest("hex");
}

/** 32 random bytes, so a key is as hard to guess as the hash that stores it. */
export function mintKey() {
  return `${KEY_PREFIX}${randomBytes(32).toString("base64url")}`;
}

export function listKeys(uid: string) {
  return db
    .select({
      id: apiKeys.id,
      name: apiKeys.name,
      prefix: apiKeys.prefix,
      created_at: apiKeys.created_at,
      last_used_at: apiKeys.last_used_at,
    })
    .from(apiKeys)
    .where(eq(apiKeys.user_id, uid))
    .orderBy(asc(apiKeys.created_at));
}

/** Returns the key itself, which is the only time it is ever available. */
export async function createKey(uid: string, name: string) {
  const key = mintKey();

  await db.insert(apiKeys).values({
    user_id: uid,
    name,
    prefix: key.slice(0, KEY_PREFIX.length + 6),
    key_hash: hashKey(key),
  });

  return key;
}

export async function revokeKey(uid: string, id: string) {
  await db.delete(apiKeys).where(and(eq(apiKeys.user_id, uid), eq(apiKeys.id, id)));
}

/**
 * The user a bearer key belongs to, or null. Looked up by hash, so the
 * comparison is an index probe on a value an attacker cannot steer towards a
 * timing difference that matters.
 */
export async function userForKey(key: string) {
  if (!key.startsWith(KEY_PREFIX) || key.length > 128) {
    return null;
  }

  const [row] = await db
    .update(apiKeys)
    .set({ last_used_at: new Date() })
    .where(eq(apiKeys.key_hash, hashKey(key)))
    .returning({ user_id: apiKeys.user_id });

  return row?.user_id ?? null;
}
