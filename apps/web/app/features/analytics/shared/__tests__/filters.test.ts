import { describe, expect, it } from "vitest";
import { addFilter, clearFilters, parseFilters, removeFilter } from "../filters";

describe("parseFilters", () => {
  it("reads every known key, keeps the empty bucket and ignores the rest", () => {
    const params = new URLSearchParams("range=7d&country=IT&country=FR&referrer=&nope=1");

    expect(parseFilters(params)).toEqual([
      { key: "referrer", values: [""] },
      { key: "country", values: ["IT", "FR"] },
    ]);
  });

  it("drops duplicates and bounds what one URL can ask for", () => {
    const params = new URLSearchParams();

    for (let i = 0; i < 50; i += 1) {
      params.append("page", `/p${i % 30}`);
    }

    params.append("os", "x".repeat(2000));

    const filters = parseFilters(params);

    expect(filters).toEqual([{ key: "page", values: expect.any(Array) }]);
    expect(filters[0].values).toHaveLength(20);
  });
});

describe("editing filters", () => {
  it("adds a value once and removes values or whole dimensions", () => {
    const params = new URLSearchParams("range=7d");

    addFilter(params, "country", "IT");
    addFilter(params, "country", "IT");
    addFilter(params, "country", "FR");
    addFilter(params, "browser", "Firefox");

    expect(params.getAll("country")).toEqual(["IT", "FR"]);

    removeFilter(params, "country", "IT");
    expect(params.getAll("country")).toEqual(["FR"]);

    removeFilter(params, "browser");
    expect(params.has("browser")).toBe(false);

    clearFilters(params);
    expect(params.toString()).toBe("range=7d");
  });
});
