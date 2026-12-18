import { getUser } from "./queries.server";
import {
  disable,
  enable,
  startEnrollment,
  twoFactorEnabled,
  verifySecondFactor,
} from "./two-factor.server";

/**
 * The two-factor card's intents, posted to the account route. Null for any
 * other intent. Turning it on or off takes a current code, so a session left
 * open on someone else's computer cannot quietly change either way.
 */
export async function twoFactorAction(uid: string, formData: FormData) {
  const intent = formData.get("intent");

  if (intent !== "start-2fa" && intent !== "confirm-2fa" && intent !== "disable-2fa") {
    return null;
  }

  const user = await getUser(uid);

  if (!user) {
    throw new Response("Not found", { status: 404 });
  }

  if (intent === "start-2fa") {
    if (!twoFactorEnabled(user)) {
      await startEnrollment(user);
    }

    return { ok: true };
  }

  const code = String(formData.get("code") ?? "");

  if (intent === "confirm-2fa") {
    if (twoFactorEnabled(user)) {
      return { error: "Two-factor sign-in is already on." };
    }

    if (!(await verifySecondFactor(user, code, { allowRecovery: false }))) {
      return {
        error: "That code didn't match. Check the time on your phone and try the newest one.",
      };
    }

    return { recoveryCodes: await enable(uid) };
  }

  if (!twoFactorEnabled(user) || !(await verifySecondFactor(user, code, { allowRecovery: true }))) {
    return { error: "That code didn't work." };
  }

  await disable(uid);

  return { ok: true };
}
