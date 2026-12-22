import { describe, expect, it } from "vitest";
import { csvCell, dashboardCsv } from "../export.server";
import type { DashboardPayload } from "../loader.server";

describe("csvCell", () => {
  it("quotes what RFC 4180 needs quoted", () => {
    expect(csvCell("plain")).toBe("plain");
    expect(csvCell('say "hi", twice')).toBe('"say ""hi"", twice"');
    expect(csvCell("two\nlines")).toBe('"two\nlines"');
    expect(csvCell(null)).toBe("");
    expect(csvCell(12.5)).toBe("12.5");
  });

  it("turns anything a spreadsheet would run into text", () => {
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell("+1")).toBe("'+1");
    expect(csvCell("@sum")).toBe("'@sum");
    expect(csvCell(-3)).toBe("-3");
  });
});

describe("dashboardCsv", () => {
  const empty = { unit: "views" as const, rows: [] };
  const sessions = { unit: "sessions" as const, rows: [] };

  const data = {
    range: "LAST_7_DAYS",
    from: 0,
    to: 86_400_000,
    unit: "day",
    tz: "UTC",
    filters: [],
    metric: "pageviews",
    compare: false,
    stats: {
      visits: 10,
      uniqueVisits: 4,
      sessions: 5,
      bounces: 2,
      avgDuration: null,
      avgScroll: 0.5,
    },
    previousStats: {
      visits: 0,
      uniqueVisits: 0,
      sessions: 0,
      bounces: 0,
      avgDuration: null,
      avgScroll: null,
    },
    series: [{ timeseries: "1970-01-01T00:00:00.000Z", count: 10 }],
    breakdowns: {
      pages: { unit: "views", rows: [{ element: "/", count: 10, unique: 4 }] },
      entryPages: sessions,
      exitPages: sessions,
      referrers: sessions,
      channels: { unit: "sessions", rows: [{ element: "search", count: 5, unique: 4 }] },
      browsers: empty,
      os: empty,
      devices: empty,
      countries: empty,
      locales: empty,
      utmSources: sessions,
      utmMediums: sessions,
      utmCampaigns: sessions,
      utmTerms: sessions,
      utmContents: sessions,
    },
    events: [{ name: "purchase", count: 2, unique: 2, revenue: [{ currency: "EUR", total: 98 }] }],
    properties: [{ key: "plan", unit: "events", rows: [{ element: "pro", count: 2, unique: 2 }] }],
    funnels: [
      {
        id: "f1",
        name: "Signup",
        steps: [
          { kind: "page", value: "/pricing" },
          { kind: "event", value: "signup" },
        ],
        counts: [
          { sessions: 10, visitors: 9 },
          { sessions: 3, visitors: 3 },
        ],
      },
    ],
    annotations: [],
    includesImported: false,
  } satisfies DashboardPayload;

  it("writes every section with the same five columns", () => {
    const lines = dashboardCsv(data).trimEnd().split("\r\n");

    expect(lines[0]).toBe("section,item,value,unit,daily_visitors");
    expect(lines).toContain("summary,pageviews,10,views,");
    expect(lines).toContain("summary,avg_visit_ms,,ms,");
    expect(lines).toContain("chart_day,1970-01-01T00:00:00.000Z,10,pageviews,");
    expect(lines).toContain("pages,/,10,views,4");
    expect(lines).toContain("channels,search,5,sessions,4");
    expect(lines).toContain("goals,purchase,2,events,2");
    expect(lines).toContain("goal_revenue,purchase (EUR),98,EUR,");
    expect(lines).toContain("property:plan,pro,2,events,2");
    expect(lines).toContain("funnel:Signup,1. /pricing,10,sessions,9");
    expect(lines).toContain("funnel:Signup,2. signup,3,sessions,3");

    for (const row of lines) {
      expect(row.split(",")).toHaveLength(5);
    }
  });
});
