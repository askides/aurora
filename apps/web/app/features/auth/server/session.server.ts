import { createHmac } from "node:crypto";
import { createCookieSessionStorage, redirect } from "react-router";
import { getUser } from "./queries.server";

type SessionData = {
  userId: string;
  credential: string;
  /** A password that checked out, waiting on its second factor. See startSecondFactor. */
  pending: string;
};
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

  // Named field by field: the row also holds the TOTP secret and recovery
  // hashes, and this object is handed to the browser by the layout loader.
  return {
    id: user.id,
    firstname: user.firstname,
    lastname: user.lastname,
    email: user.email,
    created_at: user.created_at,
    updated_at: user.updated_at,
  };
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

/** How long a correct password waits for its code before signing in starts over. */
const PENDING_MS = 10 * 60_000;

/**
 * The first half of signing in with two factors: the password was right, so
 * the cookie records who is signing in, but grants nothing until the code is
 * checked by /signin/verify. It carries the same password stamp a session
 * does, so changing the password also voids a sign-in halfway through.
 */
export async function startSecondFactor(user: SessionSubject, redirectTo: string) {
  const session = await getSession();

  session.set(
    "pending",
    JSON.stringify({
      uid: user.id,
      credential: credentialStamp(user.password),
      at: Date.now(),
      redirectTo,
    }),
  );

  return redirect("/signin/verify", {
    headers: { "Set-Cookie": await commitSession(session) },
  });
}

/** The user halfway through signing in, and where they were going, or null. */
export async function pendingSecondFactor(request: Request) {
  const session = await getSession(request.headers.get("Cookie"));
  const raw = session.get("pending");

  if (!raw) {
    return null;
  }

  try {
    const pending = JSON.parse(raw) as {
      uid: string;
      credential: string;
      at: number;
      redirectTo: string;
    };

    const user = Date.now() - pending.at < PENDING_MS ? await getUser(pending.uid) : null;

    if (!user || credentialStamp(user.password) !== pending.credential) {
      return null;
    }

    return { user, redirectTo: pending.redirectTo };
  } catch {
    return null;
  }
}

export async function signout(request: Request) {
  const session = await getSession(request.headers.get("Cookie"));

  return redirect("/signin", {
    headers: { "Set-Cookie": await destroySession(session) },
  });
}
