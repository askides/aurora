import { describe, expect, it, vi } from "vitest";

vi.mock("~/features/sites/server/access.server", () => {
  return { requireWebsiteAccess: vi.fn() };
});

vi.mock("~/features/analytics/server/loader.server", () => {
  return { loadDashboard: vi.fn() };
});

const { headers: rootHeaders } = await import("../root");
const { headers: publicHeaders } = await import("~/routes/public/analytics.public");

type HeadersArgs = Parameters<typeof rootHeaders>[0];

function args(parentHeaders: Headers) {
  return { parentHeaders } as unknown as HeadersArgs;
}

describe("document headers", () => {
  it("keeps every page out of another site's frames", () => {
    const headers = new Headers(rootHeaders(args(new Headers())));

    expect(headers.get("Content-Security-Policy")).toBe("frame-ancestors 'none'");
    expect(headers.get("X-Frame-Options")).toBe("DENY");
    expect(headers.get("X-Content-Type-Options")).toBe("nosniff");
  });

  it("lets a shared dashboard be embedded and keeps the rest", () => {
    const parent = new Headers(rootHeaders(args(new Headers())));
    const headers = new Headers(publicHeaders(args(parent) as never));

    expect(headers.has("Content-Security-Policy")).toBe(false);
    expect(headers.has("X-Frame-Options")).toBe(false);
    expect(headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(headers.get("Referrer-Policy")).toBe("strict-origin-when-cross-origin");
  });
});
