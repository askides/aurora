import { describe, expect, it } from "vitest";
import { safeRedirect } from "../redirect";

describe("safeRedirect", () => {
  it.each([
    ["/", "/"],
    ["/websites/abc/analytics", "/websites/abc/analytics"],
    ["/websites/abc/analytics?range=7d#top", "/websites/abc/analytics?range=7d#top"],
  ])("keeps the same-origin path %s", (input, expected) => {
    expect(safeRedirect(input)).toBe(expected);
  });

  it.each([
    null,
    undefined,
    "",
    "https://evil.example",
    "//evil.example",
    "//evil.example/websites",
    "/\\evil.example",
    "/\t/evil.example",
    "javascript:alert(1)",
    "websites",
  ])("falls back for %s", (input) => {
    expect(safeRedirect(input)).toBe("/");
  });
});
