import { describe, expect, it } from "vitest";
import { addRows, addSeries, addStatistics } from "~/features/analytics/server/imported.server";
import type { Statistics } from "~/features/analytics/shared/types";
import { before, normalizeDate, parseCsv, readImportCsv } from "../csv.server";
import type { ImportedWindow } from "../queries.server";

describe("parseCsv", () => {
  it("reads quotes, doubled quotes, CRLF and skips comments and blank lines", () => {
    expect(parseCsv('# export\r\na,"b,c"\r\n"say ""hi""",2\n\n')).toEqual([
      ["a", "b,c"],
      ['say "hi"', "2"],
    ]);
  });
});

describe("normalizeDate", () => {
  it("accepts ISO and GA dates, and only real days", () => {
    expect(normalizeDate("2026-03-01")).toBe("2026-03-01");
    expect(normalizeDate("20260301")).toBe("2026-03-01");
    expect(normalizeDate("2026-02-30")).toBeNull();
    expect(normalizeDate("03/01/2026")).toBeNull();
  });
});

describe("readImportCsv", () => {
  it("reads daily totals and fills what is optional", () => {
    const read = readImportCsv(
      "date,visitors,pageviews,sessions,bounces,avg_duration\n2026-01-02,10,30,12,20,60\n2026-01-03,5,8,,,\n",
    );

    expect(read).toEqual({
      kind: "days",
      data: {
        days: [
          // More bounces than visits is capped, and duration is per visit.
          {
            date: "2026-01-02",
            visitors: 10,
            pageviews: 30,
            sessions: 12,
            bounces: 12,
            duration: 720_000,
          },
          {
            date: "2026-01-03",
            visitors: 5,
            pageviews: 8,
            sessions: 5,
            bounces: 0,
            duration: null,
          },
        ],
        rows: [],
      },
    });
  });

  it("tells pages and sources apart by their columns", () => {
    const pages = readImportCsv(
      'Date,Page path,Views,Active users\n20260102,/pricing,"1,200",900\n',
    );

    const sources = readImportCsv(
      "date,source,visitors\n2026-01-02,(direct),40\n2026-01-02,Google,9\n",
    );

    expect(pages).toMatchObject({
      kind: "pages",
      data: {
        rows: [
          { date: "2026-01-02", kind: "page", element: "/pricing", count: 1200, visitors: 900 },
        ],
      },
    });
    expect(sources).toMatchObject({
      kind: "sources",
      data: {
        rows: [
          { kind: "source", element: "", count: 40 },
          { kind: "source", element: "google", count: 9 },
        ],
      },
    });
  });

  it("skips a totals row and names the line of a bad one", () => {
    expect(readImportCsv("date,visitors,pageviews\n2026-01-02,1,2\nTotal,1,2\n")).toMatchObject({
      data: { days: [{ date: "2026-01-02" }] },
    });
    expect(readImportCsv("date,visitors,pageviews\n2026-01-02,1,-2\n")).toEqual({
      error: "Line 2: counts must be whole numbers, 0 or more.",
    });
    expect(readImportCsv("when,visitors\nx,1\n")).toMatchObject({
      error: expect.stringContaining("No date"),
    });
  });

  it("drops every day from the first tracked one on", () => {
    const read = readImportCsv("date,visitors,pageviews\n2026-01-01,1,1\n2026-01-02,2,2\n");

    if ("error" in read) {
      throw new Error(read.error);
    }

    expect(
      before(read.data, "2026-01-02").days.map((day) => {
        return day.date;
      }),
    ).toEqual(["2026-01-01"]);
  });
});

const imported: ImportedWindow = {
  totals: {
    visitors: 10,
    pageviews: 30,
    sessions: 12,
    bounces: 6,
    duration: 120_000,
    timedSessions: 12,
  },
  daily: new Map([["2026-01-02", { pageviews: 30, visitors: 10, sessions: 12 }]]),
  pages: [{ element: "/pricing", count: 20, unique: 8 }],
  sources: [],
};

describe("merging imported history", () => {
  it("adds totals and weighs duration by visits", () => {
    const stats = {
      visits: 100,
      uniqueVisits: 40,
      sessions: 48,
      bounces: 20,
      avgDuration: 30_000,
      avgScroll: 0.5,
    } as Statistics;

    expect(addStatistics(stats, imported)).toEqual({
      visits: 130,
      uniqueVisits: 50,
      sessions: 60,
      bounces: 26,
      avgDuration: (30_000 * 48 + 120_000) / 60,
      avgScroll: 0.5,
    });
    expect(addStatistics(stats, null)).toBe(stats);
  });

  it("adds a day to its day bucket and never to an hour", () => {
    const series = [
      { timeseries: "2026-01-02T00:00:00.000Z", count: 1 },
      { timeseries: "2026-01-03T00:00:00.000Z", count: 2 },
    ];

    expect(
      addSeries(series, imported, "visitors", "day").map((point) => {
        return point.count;
      }),
    ).toEqual([11, 2]);
    expect(addSeries(series, imported, "visitors", "hour")).toBe(series);
  });

  it("merges rows by name and re-sorts", () => {
    const panel = {
      unit: "views" as const,
      rows: [
        { element: "/", count: 25, unique: 10 },
        { element: "/pricing", count: 10, unique: 5 },
      ],
    };

    expect(addRows(panel, imported.pages).rows).toEqual([
      { element: "/pricing", count: 30, unique: 13 },
      { element: "/", count: 25, unique: 10 },
    ]);
  });
});
