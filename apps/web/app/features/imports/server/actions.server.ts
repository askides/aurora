import { before, readImportCsv, type ImportData } from "./csv.server";
import { fetchGa4, parseServiceAccount } from "./ga4.server";
import { deleteImport, firstTrackedDate, saveImport } from "./queries.server";

const MAX_FILE_BYTES = 20 * 1024 * 1024;

const yesterday = () => {
  return new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
};

/** The day before `date`, as `YYYY-MM-DD`. */
const dayBefore = (date: string) => {
  return new Date(Date.parse(`${date}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
};

/**
 * The imports card's intents, posted to the site settings route (admins and
 * the owner). Null for any other intent.
 *
 * Every import is cut off the day before the site's first tracked pageview, so
 * a day is never counted both from the import and from Aurora's own events.
 */
export async function importAction(wid: string, formData: FormData) {
  const intent = formData.get("intent");

  if (intent === "delete-import") {
    await deleteImport(wid, String(formData.get("import") ?? ""));

    return { ok: true };
  }

  if (intent !== "import-csv" && intent !== "import-ga4") {
    return null;
  }

  const cutoff = await firstTrackedDate(wid);
  let data: ImportData = { days: [], rows: [] };
  let label: string;

  if (intent === "import-csv") {
    const files = formData.getAll("files").filter((file): file is File => {
      return file instanceof File && file.size > 0;
    });

    if (files.length === 0) {
      return { error: "Choose at least one CSV file." };
    }

    for (const file of files) {
      if (file.size > MAX_FILE_BYTES) {
        return { error: `${file.name} is over 20 MB.` };
      }

      const read = readImportCsv(await file.text());

      if ("error" in read) {
        return { error: `${file.name}: ${read.error}` };
      }

      data = { days: [...data.days, ...read.data.days], rows: [...data.rows, ...read.data.rows] };
    }

    label = files
      .map((file) => {
        return file.name;
      })
      .join(", ")
      .slice(0, 200);
  } else {
    const property = String(formData.get("property") ?? "")
      .trim()
      .replace(/^properties\//, "");

    const key = parseServiceAccount(String(formData.get("key") ?? ""));
    const start = String(formData.get("start") ?? "");

    if (!/^\d+$/.test(property)) {
      return { error: "The property id is the number in Admin > Property details." };
    }

    if (!key) {
      return { error: "Paste the service account's whole JSON key." };
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(start)) {
      return { error: "Pick the first day to import." };
    }

    const end = cutoff ? dayBefore(cutoff) : yesterday();

    if (start > end) {
      return { error: "Nothing to import: the site was already tracked from that day." };
    }

    try {
      data = await fetchGa4(key, property, { startDate: start, endDate: end });
    } catch (error) {
      return { error: error instanceof Error ? error.message : "Google Analytics did not answer." };
    }

    label = `Google Analytics property ${property}`;
  }

  const kept = before(data, cutoff);
  const saved = await saveImport(wid, intent === "import-csv" ? "csv" : "ga4", label, kept);

  if (!saved) {
    return {
      error: cutoff
        ? `Nothing to import before ${cutoff}, the first day Aurora tracked this site.`
        : "The import held no rows.",
    };
  }

  return {
    ok: true,
    imported: `Imported ${kept.days.length} days, ${saved.first_date} to ${saved.last_date}.`,
  };
}
