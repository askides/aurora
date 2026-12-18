import { describe, expect, it } from "vitest";
import { formatSteps, parseSteps, stepLabel, stepsProblem } from "../steps";

describe("funnel steps", () => {
  it("reads a path as a page and anything else as a goal", () => {
    expect(parseSteps(" /pricing \n\nsignup\r\n/blog/*")).toEqual([
      { kind: "page", value: "/pricing" },
      { kind: "event", value: "signup" },
      { kind: "page", value: "/blog/*" },
    ]);
  });

  it("round-trips through the settings textarea", () => {
    const text = "/pricing\nsignup";

    expect(formatSteps(parseSteps(text))).toBe(text);
  });

  it("needs between two and eight steps", () => {
    expect(stepsProblem(parseSteps("/only"))).toMatch(/at least 2/);
    expect(stepsProblem(parseSteps("/a\n/b"))).toBeNull();
    expect(
      stepsProblem(
        parseSteps(
          Array.from({ length: 9 }, (_, i) => {
            return `/p${i}`;
          }).join("\n"),
        ),
      ),
    ).toMatch(/at most 8/);
  });

  it("labels steps the way the dashboard reads them", () => {
    expect(stepLabel({ kind: "page", value: "/a" })).toBe("Visited /a");
    expect(stepLabel({ kind: "event", value: "signup" })).toBe("Completed signup");
  });
});
