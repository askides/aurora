import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../loader.server", () => {
  return { loadDashboard: vi.fn() };
});

const { loadDashboard } = await import("../loader.server");

const {
  PUBLIC_CACHE_MS,
  clearPublicDashboards,
  limitPublicReads,
  loadPublicDashboard,
  publicLimiter,
} = await import("../public.server");

const url = (query: string) => {
  return new URL(`http://localhost/websites/w1/s/analytics${query}`);
};

const request = (ip: string) => {
  return new Request("http://localhost/websites/w1/s/analytics", {
    headers: { "x-real-ip": ip },
  });
};

beforeEach(() => {
  clearPublicDashboards();
  publicLimiter.reset();
  vi.mocked(loadDashboard).mockReset();
  vi.mocked(loadDashboard).mockImplementation(async () => {
    return {} as never;
  });
});

describe("loadPublicDashboard", () => {
  it("computes a view once while it is fresh", async () => {
    const first = await loadPublicDashboard("w1", url("?range=LAST_7_DAYS&tz=UTC"), 0);
    const again = await loadPublicDashboard("w1", url("?range=LAST_7_DAYS&tz=UTC"), 1000);

    expect(again).toBe(first);
    expect(loadDashboard).toHaveBeenCalledTimes(1);
  });

  it("computes it again once it is stale", async () => {
    await loadPublicDashboard("w1", url("?tz=UTC"), 0);
    await loadPublicDashboard("w1", url("?tz=UTC"), PUBLIC_CACHE_MS);

    expect(loadDashboard).toHaveBeenCalledTimes(2);
  });

  it("shares one render between requests that arrive together", async () => {
    await Promise.all([
      loadPublicDashboard("w1", url("?tz=UTC"), 0),
      loadPublicDashboard("w1", url("?tz=UTC"), 0),
    ]);

    expect(loadDashboard).toHaveBeenCalledTimes(1);
  });

  it("keeps sites, ranges and filters apart", async () => {
    await loadPublicDashboard("w1", url("?tz=UTC"), 0);
    await loadPublicDashboard("w2", url("?tz=UTC"), 0);
    await loadPublicDashboard("w1", url("?tz=UTC&range=LAST_30_DAYS"), 0);
    await loadPublicDashboard("w1", url("?tz=UTC&country=IT"), 0);
    await loadPublicDashboard("w1", url("?tz=UTC&country=IT&country=FR"), 0);

    expect(loadDashboard).toHaveBeenCalledTimes(5);
  });

  it("ignores parameters the dashboard does not read", async () => {
    await loadPublicDashboard("w1", url("?tz=UTC&embed=true&theme=dark"), 0);
    await loadPublicDashboard("w1", url("?nonce=42&tz=UTC"), 0);

    expect(loadDashboard).toHaveBeenCalledTimes(1);
  });

  it("does not keep a render that failed", async () => {
    vi.mocked(loadDashboard).mockRejectedValueOnce(
      new Response("Invalid time zone", { status: 400 }),
    );

    await expect(loadPublicDashboard("w1", url("?tz=UTC"), 0)).rejects.toBeInstanceOf(Response);
    await loadPublicDashboard("w1", url("?tz=UTC"), 0);

    expect(loadDashboard).toHaveBeenCalledTimes(2);
  });
});

describe("limitPublicReads", () => {
  /** limitPublicReads throws a Response; unwrap it so assertions stay unconditional. */
  const refusal = (ip: string) => {
    try {
      limitPublicReads(request(ip));
    } catch (error) {
      return error as Response;
    }

    return null;
  };

  it("refuses a client that asks too often, and only that client", () => {
    for (let i = 0; i < 60; i++) {
      expect(refusal("203.0.113.1")).toBeNull();
    }

    const refused = refusal("203.0.113.1");

    expect(refused?.status).toBe(429);
    expect(Number(refused?.headers.get("Retry-After"))).toBeGreaterThan(0);
    expect(refusal("203.0.113.2")).toBeNull();
  });
});
