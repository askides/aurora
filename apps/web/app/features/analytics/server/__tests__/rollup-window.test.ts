import { describe, expect, it } from "vitest";
import { rawRanges, rolledDays, settledUntil, SETTLE_MS } from "../rollup-window.server";

const day = (iso: string) => {
  return Date.parse(`${iso}T00:00:00Z`);
};

const at = (iso: string) => {
  return Date.parse(iso);
};

describe("rolledDays", () => {
  it("covers only the whole UTC days inside the window", () => {
    expect(
      rolledDays(at("2026-12-01T10:00:00Z"), at("2026-12-08T10:00:00Z"), day("2026-12-31")),
    ).toEqual({ from: day("2026-12-02"), to: day("2026-12-08") });
  });

  it("stops where the rollups stop", () => {
    expect(
      rolledDays(at("2026-12-01T10:00:00Z"), at("2026-12-08T10:00:00Z"), day("2026-12-05")),
    ).toEqual({ from: day("2026-12-02"), to: day("2026-12-05") });
  });

  it("keeps a window that starts on midnight whole", () => {
    expect(rolledDays(day("2026-12-01"), day("2026-12-03"), day("2026-12-31"))).toEqual({
      from: day("2026-12-01"),
      to: day("2026-12-03"),
    });
  });

  it("is null without a whole rolled-up day to read", () => {
    // Never rolled up.
    expect(rolledDays(day("2026-12-01"), day("2026-12-08"), null)).toBeNull();
    // Shorter than a day once both partial ends are cut.
    expect(
      rolledDays(at("2026-12-01T10:00:00Z"), at("2026-12-02T23:00:00Z"), day("2026-12-31")),
    ).toBeNull();
    // Rolled up only to before the window.
    expect(rolledDays(day("2026-12-05"), day("2026-12-08"), day("2026-12-05"))).toBeNull();
  });
});

describe("rawRanges", () => {
  it("is the whole window when nothing is rolled up", () => {
    expect(rawRanges(1, 5, null)).toEqual([{ start: 1, end: 5 }]);
  });

  it("is the two partial ends around the rolled days, and tiles the window", () => {
    const start = at("2026-12-01T10:00:00Z");
    const end = at("2026-12-08T10:00:00Z");
    const rolled = { from: day("2026-12-02"), to: day("2026-12-05") };

    expect(rawRanges(start, end, rolled)).toEqual([
      { start, end: rolled.from },
      { start: rolled.to, end },
    ]);
  });

  it("drops an end that is empty", () => {
    const rolled = { from: day("2026-12-01"), to: day("2026-12-03") };

    expect(rawRanges(day("2026-12-01"), day("2026-12-03"), rolled)).toEqual([]);
  });
});

describe("settledUntil", () => {
  it("waits two hours past midnight before a day counts as finished", () => {
    expect(SETTLE_MS).toBe(2 * 3_600_000);
    expect(settledUntil(at("2026-12-18T01:59:00Z"))).toBe(day("2026-12-17"));
    expect(settledUntil(at("2026-12-18T02:00:00Z"))).toBe(day("2026-12-18"));
  });
});
