import { describe, expect, it } from "vitest";
import type { Statistics } from "~/modules/analytics/types";
import { change, renderAlert, renderReport } from "../content";
import {
  alertFires,
  alertQuiet,
  periodLabel,
  periodStart,
  reportDue,
  reportWindow,
} from "../periods";

const at = (iso: string) => {
  return new Date(iso);
};

const stats = (visitors: number): Statistics => {
  return {
    visits: visitors * 2,
    uniqueVisits: visitors,
    sessions: visitors,
    bounces: Math.round(visitors / 2),
    avgDuration: null,
    avgScroll: null,
  } as Statistics;
};

describe("periods", () => {
  // A Wednesday.
  const now = at("2026-03-11T15:00:00Z");

  it("starts weeks on Monday and months on the 1st, in UTC", () => {
    expect(periodStart("weekly", now).toISOString()).toBe("2026-03-09T00:00:00.000Z");
    expect(periodStart("weekly", at("2026-03-15T23:59:00Z")).toISOString()).toBe(
      "2026-03-09T00:00:00.000Z",
    );
    expect(periodStart("monthly", now).toISOString()).toBe("2026-03-01T00:00:00.000Z");
  });

  it("reports on the last whole period", () => {
    expect(reportWindow("weekly", now)).toEqual({
      start: at("2026-03-02T00:00:00Z"),
      end: at("2026-03-09T00:00:00Z"),
    });
    expect(reportWindow("monthly", at("2026-01-05T00:00:00Z"))).toEqual({
      start: at("2025-12-01T00:00:00Z"),
      end: at("2026-01-01T00:00:00Z"),
    });
  });

  it("is due once per period", () => {
    expect(reportDue("weekly", at("2026-03-08T10:00:00Z"), now)).toBe(true);
    expect(reportDue("weekly", at("2026-03-09T00:05:00Z"), now)).toBe(false);
    expect(reportDue("monthly", at("2026-02-27T00:00:00Z"), now)).toBe(true);
    expect(reportDue("monthly", at("2026-03-01T00:05:00Z"), now)).toBe(false);
  });

  it("labels the period", () => {
    expect(periodLabel("weekly", at("2026-03-02T00:00:00Z"))).toBe("week of Mar 2, 2026");
    expect(periodLabel("monthly", at("2025-12-01T00:00:00Z"))).toBe("December 2025");
  });
});

describe("alerts", () => {
  it("fires a spike at the threshold and a drop below it", () => {
    expect(alertFires("spike", 100, 100)).toBe(true);
    expect(alertFires("spike", 99, 100)).toBe(false);
    expect(alertFires("drop", 9, 10)).toBe(true);
    expect(alertFires("drop", 10, 10)).toBe(false);
  });

  it("stays quiet after firing", () => {
    const now = at("2026-03-11T15:00:00Z");

    expect(alertQuiet("spike", null, now)).toBe(false);
    expect(alertQuiet("spike", at("2026-03-11T04:00:00Z"), now)).toBe(true);
    expect(alertQuiet("spike", at("2026-03-11T02:00:00Z"), now)).toBe(false);
    expect(alertQuiet("drop", at("2026-03-10T16:00:00Z"), now)).toBe(true);
  });
});

describe("report content", () => {
  it("describes change against the previous period", () => {
    expect(change(120, 100)).toBe("+20%");
    expect(change(80, 100)).toBe("−20%");
    expect(change(5, 0)).toBe("new");
    expect(change(0, 0)).toBe("0%");
  });

  it("escapes tracked values in the html part", () => {
    const mail = renderReport({
      site: "<b>Shop</b>",
      frequency: "weekly",
      period: "week of Mar 2, 2026",
      stats: stats(120),
      previous: stats(100),
      pages: [{ element: "/<script>alert(1)</script>", count: 10, unique: 5 }],
      sources: [{ element: "", count: 4, unique: 4 }],
      link: "https://a.dev/websites/w1/analytics",
    });

    expect(mail.subject).toBe("<b>Shop</b>: 120 visitors, week of Mar 2, 2026");
    expect(mail.html).not.toContain("<script>");
    expect(mail.html).toContain("&#60;script&#62;");
    expect(mail.text).toContain("Visitors: 120 (+20% vs the week before)");
    expect(mail.text).toContain("Direct / none");
    expect(mail.text).toContain("Dashboard: https://a.dev/websites/w1/analytics");
  });

  it("leaves the link out when there is no public url", () => {
    const mail = renderAlert({ site: "Shop", kind: "drop", visitors: 2, threshold: 10 });

    expect(mail.subject).toBe("Traffic drop on Shop");
    expect(mail.text).not.toContain("http");
  });
});
