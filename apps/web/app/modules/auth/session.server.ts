import { createHmac } from "node:crypto";
import { createCookieSessionStorage, redirect } from "react-router";
import { getUser } from "./queries.server";

type SessionData = { userId: string; credential: string };
type SessionFlashData = { error: string };

const sessionSecret = process.env.SESSION_SECRET;

if (!sessionSecret) {
  throw new Error("SESSION_SECRET is not set");
}

export const sessionStorage = createCookieSessionStorage<SessionData, SessionFlashData>({
  cookie: {
    name: "__aurora_session",
    httpOnly: true,
    path: "/",
    sameSite: "lax",
    secrets: [sessionSecret],
    secure: process.env.NODE_ENV === "production",
    maxAge: 60 * 60 * 24 * 30,
  },
});

export const { getSession, commitSession, destroySession } = sessionStorage;

/**
 * A stamp of the user's current password, carried in the session.
 *
 * The session lives entirely in a signed cookie, so the server keeps nothing it
 * could revoke: a copied cookie stayed valid for its full 30 days even after
 * the owner changed their password. Every password change writes a new bcrypt
 * hash with a new salt, so a stamp taken from the hash stops matching the
 * moment the password changes, and every session issued before it is refused.
 *
 * Keyed with the session secret so the cookie never carries anything derived
 * from the hash that could be checked offline.
 */
function credentialStamp(passwordHash: string) {
  return createHmac("sha256", sessionSecret!).update(passwordHash).digest("base64url").slice(0, 22);
}

type SessionSubject = { id: string; password: string };

export type SessionUser = {
  id: string;
  firstname: string;
  lastname: string;
  email: string;
  created_at: Date;
  updated_at: Date;
};

/** Resolves the signed-in user, or null. Never throws. */
export async function getCurrentUser(request: Request): Promise<SessionUser | null> {
  const session = await getSession(request.headers.get("Cookie"));
  const userId = session.get("userId");

  if (!userId) {
    return null;
  }

  const user = await getUser(userId);

  if (!user) {
    return null;
  }

  // Also refuses sessions issued before the stamp existed, which signs
  // everyone out once when this ships.
  if (session.get("credential") !== credentialStamp(user.password)) {
    return null;
  }

  const { password: _password, ...safeUser } = user;

  return safeUser;
}

/** Resolves the signed-in user or redirects to /signin, preserving the target. */
export async function requireUser(request: Request): Promise<SessionUser> {
  const user = await getCurrentUser(request);

  if (!user) {
    const url = new URL(request.url);

    const params = new URLSearchParams({
      redirectTo: url.pathname + url.search,
    });

    throw redirect(`/signin?${params}`);
  }

  return user;
}

/** A Set-Cookie value for a fresh session belonging to `user`. */
export async function userSessionCookie(user: SessionSubject) {
  const session = await getSession();

  session.set("userId", user.id);
  session.set("credential", credentialStamp(user.password));

  return commitSession(session);
}

export async function createUserSession(user: SessionSubject, redirectTo: string) {
  return redirect(redirectTo, {
    headers: { "Set-Cookie": await userSessionCookie(user) },
  });
}

export async function signout(request: Request) {
  const session = await getSession(request.headers.get("Cookie"));

  return redirect("/signin", {
    headers: { "Set-Cookie": await destroySession(session) },
  });
}
