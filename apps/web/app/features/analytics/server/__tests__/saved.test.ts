import { describe, expect, it, vi } from "vitest";
import { annotationBucket } from "~/features/analytics/ui/annotations";

vi.stubEnv("DATABASE_URL", "postgres://stub@localhost/stub");

const { segmentQuery } = await import("../saved.server");

describe("segmentQuery", () => {
  it("keeps only the filters, in a stable order", () => {
    expect(
      segmentQuery("range=7d&tz=UTC&country=IT&channel=search&metric=sessions&country=FR"),
    ).toBe("channel=search&country=IT&country=FR");
  });

  it("keeps the empty bucket and nothing that is not a filter", () => {
    expect(segmentQuery("referrer=&evil=1")).toBe("referrer=");
    expect(segmentQuery("range=7d")).toBe("");
  });
});

describe("annotationBucket", () => {
  // 2026-01-09 22:30 in New York is 03:30 UTC on the 10th.
  const at = Date.UTC(2026, 0, 10, 3, 30);

  it("puts a note on the day it falls on in the charted zone", () => {
    expect(annotationBucket(at, "America/New_York", "day")).toBe("2026-01-09T00:00:00.000Z");
    expect(annotationBucket(at, "UTC", "day")).toBe("2026-01-10T00:00:00.000Z");
  });

  it("and on the hour, for an hourly chart", () => {
    expect(annotationBucket(at, "America/New_York", "hour")).toBe("2026-01-09T22:00:00.000Z");
  });
});
