/**
 * Parsing for imported history. Pure, so the settings route and the tests
 * share it, and the import is validated whole before anything is written.
 */

export type ImportedDay = {
  date: string;
  visitors: number;
  pageviews: number;
  sessions: number;
  bounces: number;
  /** The day's total visit time in ms, or null when the export had none. */
  duration: number | null;
};

export type ImportedRow = {
  date: string;
  kind: "page" | "source";
  element: string;
  count: number;
  visitors: number;
};

export type ImportData = { days: ImportedDay[]; rows: ImportedRow[] };

export const MAX_IMPORT_ROWS = 500_000;

/** RFC 4180: quoted fields, doubled quotes, CRLF or LF. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;

  for (let i = 0; i < text.length; i++) {
    const char = text[i];

    if (quoted) {
      if (char === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (char === '"') {
        quoted = false;
      } else {
        field += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[i + 1] === "\n") {
        i++;
      }

      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += char;
    }
  }

  if (field !== "" || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  // Exports often start with comment lines (GA4 writes "# ----") and end blank.
  return rows.filter((cells) => {
    return !(cells.length === 1 && cells[0].trim() === "") && !cells[0]?.startsWith("#");
  });
}

/** `2026-03-01` or GA's `20260301`, checked to be a real day. */
export function normalizeDate(value: string) {
  const trimmed = value.trim();
  const match = /^(\d{4})-?(\d{2})-?(\d{2})$/.exec(trimmed);

  if (!match) {
    return null;
  }

  const iso = `${match[1]}-${match[2]}-${match[3]}`;
  const parsed = new Date(`${iso}T00:00:00Z`);

  return Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== iso ? null : iso;
}

const count = (value: string | undefined) => {
  if (value === undefined || value.trim() === "") {
    return null;
  }

  const number = Number(value.replaceAll(",", "").trim());

  return Number.isFinite(number) && number >= 0 ? Math.round(number) : Number.NaN;
};

const HEADERS = {
  date: ["date", "day"],
  visitors: ["visitors", "users", "active users", "total users", "unique visitors"],
  pageviews: ["pageviews", "views", "page views", "screen page views"],
  sessions: ["sessions", "visits"],
  bounces: ["bounces"],
  avgDuration: ["avg_duration", "visit duration", "average session duration"],
  path: ["path", "page", "page path", "page path and screen class", "pagepath"],
  source: ["source", "session source", "referrer", "sessionsource"],
} as const;

type Column = keyof typeof HEADERS;

function columns(header: string[]) {
  const names = header.map((name) => {
    return name.trim().toLowerCase().replaceAll("_", " ");
  });

  const found: Partial<Record<Column, number>> = {};

  for (const [column, aliases] of Object.entries(HEADERS) as [Column, readonly string[]][]) {
    const index = names.findIndex((name) => {
      return aliases.some((alias) => {
        return alias.replaceAll("_", " ") === name;
      });
    });

    if (index !== -1) {
      found[column] = index;
    }
  }

  return found;
}

/** "(direct)" and "(none)" are how GA spells no referrer; Aurora's is empty. */
export function normalizeSource(value: string) {
  const trimmed = value.trim().toLowerCase();

  return trimmed === "(direct)" || trimmed === "(none)" || trimmed === "direct" ? "" : trimmed;
}

/**
 * Reads one CSV of daily totals, pages or sources, told apart by their
 * headers. Returns what it read, or the first problem, with its line number.
 */
export function readImportCsv(
  text: string,
): { data: ImportData; kind: "days" | "pages" | "sources" } | { error: string } {
  const [header, ...lines] = parseCsv(text);

  if (!header) {
    return { error: "The file is empty." };
  }

  if (lines.length > MAX_IMPORT_ROWS) {
    return { error: `A file can have at most ${MAX_IMPORT_ROWS.toLocaleString("en-US")} rows.` };
  }

  const at = columns(header);

  const kind = at.path !== undefined ? "pages" : at.source !== undefined ? "sources" : "days";

  if (at.date === undefined) {
    return { error: "No date column. The first row must name the columns, starting with date." };
  }

  const data: ImportData = { days: [], rows: [] };

  for (const [index, cells] of lines.entries()) {
    const line = index + 2;
    const date = normalizeDate(cells[at.date] ?? "");

    const cell = (column: Column) => {
      return at[column] === undefined ? undefined : cells[at[column]];
    };

    if (!date) {
      // GA4 exports end with a totals row that has no date.
      if ((cells[at.date] ?? "").trim() === "" || /total/i.test(cells[at.date] ?? "")) {
        continue;
      }

      return { error: `Line ${line}: "${cells[at.date]}" is not a date (use 2026-03-01).` };
    }

    const visitors = count(cell("visitors"));
    const pageviews = count(cell("pageviews"));

    if (kind === "days") {
      const sessions = count(cell("sessions"));
      const bounces = count(cell("bounces"));
      const avg = cell("avgDuration");
      const seconds = avg === undefined || avg.trim() === "" ? null : Number(avg.trim());

      if (visitors === null || pageviews === null) {
        return { error: "Daily totals need visitors and pageviews columns." };
      }

      if ([visitors, pageviews, sessions, bounces].some(Number.isNaN)) {
        return { error: `Line ${line}: counts must be whole numbers, 0 or more.` };
      }

      if (seconds !== null && !(Number.isFinite(seconds) && seconds >= 0)) {
        return { error: `Line ${line}: visit duration must be seconds, 0 or more.` };
      }

      const visits = sessions ?? visitors;

      data.days.push({
        date,
        visitors,
        pageviews,
        sessions: visits,
        bounces: Math.min(bounces ?? 0, visits),
        duration: seconds === null ? null : Math.round(seconds * visits * 1000),
      });
    } else {
      const element =
        kind === "pages" ? (cell("path") ?? "").trim() : normalizeSource(cell("source") ?? "");

      const amount = kind === "pages" ? pageviews : visitors;

      if (amount === null) {
        return {
          error:
            kind === "pages"
              ? "A pages file needs a pageviews column."
              : "A sources file needs a visitors column.",
        };
      }

      if (Number.isNaN(amount) || Number.isNaN(visitors)) {
        return { error: `Line ${line}: counts must be whole numbers, 0 or more.` };
      }

      data.rows.push({
        date,
        kind: kind === "pages" ? "page" : "source",
        element: element.slice(0, 2048),
        count: amount,
        visitors: visitors ?? amount,
      });
    }
  }

  return { data, kind };
}

/** The import with every day from `cutoff` on removed, so nothing is counted twice. */
export function before(data: ImportData, cutoff: string | null): ImportData {
  if (!cutoff) {
    return data;
  }

  return {
    days: data.days.filter((day) => {
      return day.date < cutoff;
    }),
    rows: data.rows.filter((row) => {
      return row.date < cutoff;
    }),
  };
}

export function dateSpan(data: ImportData) {
  const dates = [...data.days, ...data.rows].map((entry) => {
    return entry.date;
  });

  if (dates.length === 0) {
    return null;
  }

  dates.sort();

  return { first: dates[0], last: dates.at(-1)! };
}
