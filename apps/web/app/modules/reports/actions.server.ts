import { roleOn } from "~/modules/teams/queries.server";
import { getWebsite } from "~/modules/websites/queries.server";
import { setAlert, setReport } from "./queries.server";

const MAX_THRESHOLD = 10_000_000;

/**
 * The mail card's intents, posted to the account route. Null for any other
 * intent. Every change is checked against the site, so nobody can subscribe
 * to mail about a site they cannot open.
 */
export async function mailAction(uid: string, formData: FormData) {
  const intent = formData.get("intent");

  if (intent !== "set-report" && intent !== "set-alert") {
    return null;
  }

  const website = await getWebsite(String(formData.get("website") ?? ""));

  if (!website || !(await roleOn(uid, website))) {
    throw new Response("Not found", { status: 404 });
  }

  if (intent === "set-report") {
    const frequency = formData.get("frequency");

    if (frequency !== "weekly" && frequency !== "monthly") {
      return { error: "Pick weekly or monthly." };
    }

    await setReport(uid, website.id, frequency, formData.get("on") === "true");

    return { ok: true };
  }

  const kind = formData.get("kind");
  const raw = String(formData.get("threshold") ?? "").trim();
  const threshold = raw === "" ? null : Number(raw);

  if (kind !== "spike" && kind !== "drop") {
    return { error: "Unknown alert." };
  }

  if (
    threshold !== null &&
    !(Number.isInteger(threshold) && threshold >= 1 && threshold <= MAX_THRESHOLD)
  ) {
    return { error: "An alert needs a whole number of visitors, 1 or more." };
  }

  await setAlert(uid, website.id, kind, threshold);

  return { ok: true };
}
