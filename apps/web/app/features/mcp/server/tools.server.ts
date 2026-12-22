import { loadDashboard } from "~/features/analytics/server/loader.server";
import { FILTER_KEYS } from "~/features/analytics/shared/filters";
import {
  bucketsWithin,
  endOfZonedDayExclusive,
  isValidTimeZone,
  startOfZonedDay,
} from "~/features/analytics/shared/timezone";
import { roleOn } from "~/features/sites/server/members.server";
import { getUserWebsites, getWebsite } from "~/features/sites/server/queries.server";

/** A tool's failure the model should read and can correct, not a protocol error. */
export class ToolError extends Error {}

const PERIODS = { "24h": "LAST_24_HOURS", "7d": "LAST_7_DAYS", "30d": "LAST_30_DAYS" } as const;

const windowSchema = {
  site_id: { type: "string", description: "A site id from list_sites." },
  period: {
    type: "string",
    enum: ["24h", "7d", "30d", "custom"],
    description: "A rolling window ending now, or custom with from and to. Defaults to 7d.",
  },
  from: {
    type: "string",
    format: "date",
    description: "First day, YYYY-MM-DD, for period custom.",
  },
  to: {
    type: "string",
    format: "date",
    description: "Last day, YYYY-MM-DD, inclusive, for period custom.",
  },
  timezone: {
    type: "string",
    description: "IANA zone the days are counted in, such as Europe/Rome. Defaults to UTC.",
  },
  filters: {
    type: "object",
    description: `Only count visits matching these. Keys: ${FILTER_KEYS.join(", ")}. A value is a string or a list of strings (any of them matches); "" matches an empty value, such as no referrer.`,
    additionalProperties: {
      anyOf: [{ type: "string" }, { type: "array", items: { type: "string" } }],
    },
  },
};

export const TOOLS = [
  {
    name: "list_sites",
    title: "List sites",
    description: "The sites this API key can read, with their ids, names and URLs.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: "get_stats",
    title: "Get site statistics",
    description:
      "Traffic for one site over a window: pageviews, daily visitors, visits, bounce rate, visit duration and scroll depth with the previous window for comparison, and the top 10 of every breakdown (pages, entry and exit pages, referrers, channels, countries, devices, browsers, OS, languages, UTM), goals and funnels. Visitors are counted per day, without cookies.",
    inputSchema: {
      type: "object",
      properties: windowSchema,
      required: ["site_id"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: "get_timeseries",
    title: "Get a site's traffic over time",
    description:
      "One point per hour (windows up to two days) or per day, for pageviews, visitors or sessions.",
    inputSchema: {
      type: "object",
      properties: {
        ...windowSchema,
        metric: {
          type: "string",
          enum: ["pageviews", "visitors", "sessions"],
          description: "Defaults to pageviews.",
        },
      },
      required: ["site_id"],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
] as const;

type Args = Record<string, unknown>;

const day = (value: unknown, name: string) => {
  const match = typeof value === "string" ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(value) : null;

  if (!match) {
    throw new ToolError(`${name} must be a date like 2026-03-01.`);
  }

  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
};

/** The dashboard query string a tool call stands for, so it reuses the dashboard loader. */
export function dashboardQuery(args: Args) {
  const params = new URLSearchParams();
  const tz = typeof args.timezone === "string" && args.timezone ? args.timezone : "UTC";

  if (!isValidTimeZone(tz)) {
    throw new ToolError(`Unknown time zone "${tz}". Use an IANA name such as Europe/Rome.`);
  }

  params.set("tz", tz);

  const period = args.period ?? "7d";

  if (period === "custom") {
    const from = startOfZonedDay(day(args.from, "from"), tz);
    const to = endOfZonedDayExclusive(day(args.to, "to"), tz);

    if (to <= from) {
      throw new ToolError("to must be on or after from.");
    }

    params.set("from", String(from));
    params.set("to", String(to));
  } else if (typeof period === "string" && period in PERIODS) {
    params.set("range", PERIODS[period as keyof typeof PERIODS]);
  } else {
    throw new ToolError("period must be 24h, 7d, 30d or custom.");
  }

  if (typeof args.metric === "string") {
    params.set("metric", args.metric);
  }

  if (args.filters !== undefined) {
    if (typeof args.filters !== "object" || args.filters === null || Array.isArray(args.filters)) {
      throw new ToolError("filters must be an object of key to value.");
    }

    for (const [key, value] of Object.entries(args.filters)) {
      if (!(FILTER_KEYS as readonly string[]).includes(key)) {
        throw new ToolError(`Unknown filter "${key}". Use one of: ${FILTER_KEYS.join(", ")}.`);
      }

      for (const one of Array.isArray(value) ? value : [value]) {
        params.append(key, String(one));
      }
    }
  }

  return params;
}

async function siteFor(uid: string, args: Args) {
  const website = typeof args.site_id === "string" ? await getWebsite(args.site_id) : null;

  // Same answer for a site that is not there and one that is not theirs.
  if (!website || !(await roleOn(uid, website))) {
    throw new ToolError("No such site. Call list_sites for the ids this key can read.");
  }

  return website;
}

async function dashboard(uid: string, args: Args) {
  const website = await siteFor(uid, args);

  try {
    return {
      website,
      data: await loadDashboard(website.id, new URL(`http://mcp/?${dashboardQuery(args)}`)),
    };
  } catch (error) {
    if (error instanceof Response) {
      throw new ToolError(await error.text());
    }

    throw error;
  }
}

const top = <T extends { rows: unknown[] }>(panel: T) => {
  return { ...panel, rows: panel.rows.slice(0, 10) };
};

export async function callTool(uid: string, name: string, args: Args) {
  if (name === "list_sites") {
    const sites = await getUserWebsites(uid);

    return {
      sites: sites.map((site) => {
        return { id: site.id, name: site.name, url: site.url, role: site.role };
      }),
    };
  }

  if (name === "get_stats") {
    const { website, data } = await dashboard(uid, args);

    return {
      site: { id: website.id, name: website.name },
      window: {
        from: new Date(data.from).toISOString(),
        to: new Date(data.to).toISOString(),
        timezone: data.tz,
      },
      filters: data.filters,
      includes_imported_history: data.includesImported,
      stats: data.stats,
      previous_stats: data.previousStats,
      breakdowns: Object.fromEntries(
        Object.entries(data.breakdowns).map(([key, panel]) => {
          return [key, top(panel)];
        }),
      ),
      goals: data.events.slice(0, 20),
      funnels: data.funnels,
    };
  }

  if (name === "get_timeseries") {
    const { website, data } = await dashboard(uid, args);

    return {
      site: { id: website.id, name: website.name },
      metric: data.metric,
      unit: data.unit,
      timezone: data.tz,
      // The query pads a bucket at the window's exclusive end; it never holds anything.
      points: bucketsWithin(data.series, data.to, data.tz).map((point) => {
        return { bucket: point.timeseries, count: point.count };
      }),
    };
  }

  throw new ToolError(`Unknown tool "${name}".`);
}
