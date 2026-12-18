import { beforeEach, describe, expect, it, vi } from "vitest";

vi.stubEnv("DATABASE_URL", "postgres://stub@localhost/stub");

const userForKey = vi.fn<(key: string) => Promise<string | null>>();
const loadDashboard = vi.fn();
const getWebsite = vi.fn();

vi.mock("~/features/api-keys/server/keys.server", () => {
  return { userForKey };
});
vi.mock("~/features/analytics/server/loader.server", () => {
  return { loadDashboard };
});
vi.mock("~/features/sites/server/queries.server", () => {
  return { getWebsite, getUserWebsites: vi.fn().mockResolvedValue([]) };
});
vi.mock("~/features/sites/server/members.server", () => {
  return {
    roleOn: (uid: string, website: { user_id: string }) => {
      return Promise.resolve(website.user_id === uid ? "owner" : null);
    },
  };
});

const { dashboardQuery, ToolError } = await import("../tools.server");
const { handleMcp } = await import("../protocol.server");

const post = (body: unknown, key: string | null = "aur_ok") => {
  return handleMcp(
    new Request("http://localhost/api/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(key ? { authorization: `Bearer ${key}` } : {}),
      },
      body: JSON.stringify(body),
    }),
  );
};

const rpc = async (method: string, params?: Record<string, unknown>) => {
  const response = await post({ jsonrpc: "2.0", id: 1, method, params });

  return response.json() as Promise<{
    result?: Record<string, unknown>;
    error?: { code: number; message: string };
  }>;
};

beforeEach(() => {
  vi.clearAllMocks();
  userForKey.mockImplementation((key) => {
    return Promise.resolve(key === "aur_ok" ? "u1" : null);
  });
});

describe("dashboardQuery", () => {
  it("turns a tool call into the dashboard's query string", () => {
    expect(
      dashboardQuery({
        period: "30d",
        timezone: "Europe/Rome",
        filters: { country: ["IT", "FR"], referrer: "" },
      }).toString(),
    ).toBe("tz=Europe%2FRome&range=LAST_30_DAYS&country=IT&country=FR&referrer=");
  });

  it("pins custom days in the zone, end inclusive", () => {
    const params = dashboardQuery({ period: "custom", from: "2026-01-01", to: "2026-01-01" });

    expect(Number(params.get("from"))).toBe(Date.UTC(2026, 0, 1));
    expect(Number(params.get("to"))).toBe(Date.UTC(2026, 0, 2));
  });

  it("says what is wrong in words the model can fix", () => {
    expect(() => {
      return dashboardQuery({ timezone: "Mars/Olympus" });
    }).toThrow(ToolError);
    expect(() => {
      return dashboardQuery({ filters: { planet: "x" } });
    }).toThrow(/Unknown filter "planet"/);
    expect(() => {
      return dashboardQuery({ period: "custom", from: "2026-02-01", to: "2026-01-01" });
    }).toThrow("to must be on or after from.");
  });
});

describe("the MCP endpoint", () => {
  it("wants an API key", async () => {
    const response = await post({ jsonrpc: "2.0", id: 1, method: "tools/list" }, null);

    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toContain("Bearer");
  });

  it("negotiates the older handshake and accepts its notification", async () => {
    const init = await rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {} });

    expect(init.result).toMatchObject({
      protocolVersion: "2025-06-18",
      capabilities: { tools: {} },
    });
    expect((await post({ jsonrpc: "2.0", method: "notifications/initialized" })).status).toBe(202);
  });

  it("answers server/discover and refuses a version it does not speak", async () => {
    expect((await rpc("server/discover")).result).toMatchObject({
      resultType: "complete",
      supportedVersions: expect.arrayContaining(["2026-07-28", "2025-11-25"]),
    });
    expect(
      (
        await rpc("tools/list", {
          _meta: { "io.modelcontextprotocol/protocolVersion": "1900-01-01" },
        })
      ).error,
    ).toMatchObject({ code: -32_022 });
  });

  it("lists three read-only tools", async () => {
    const { result } = await rpc("tools/list");
    const tools = result?.tools as { name: string; annotations: { readOnlyHint: boolean } }[];

    expect(
      tools.map((tool) => {
        return tool.name;
      }),
    ).toEqual(["list_sites", "get_stats", "get_timeseries"]);
    expect(
      tools.every((tool) => {
        return tool.annotations.readOnlyHint;
      }),
    ).toBe(true);
  });

  it("hides other people's sites as a tool error", async () => {
    getWebsite.mockResolvedValue({ id: "w1", user_id: "someone-else" });

    const { result } = await rpc("tools/call", { name: "get_stats", arguments: { site_id: "w1" } });

    expect(result).toMatchObject({ isError: true });
    expect(loadDashboard).not.toHaveBeenCalled();
  });

  it("answers get_stats from the dashboard loader", async () => {
    getWebsite.mockResolvedValue({ id: "w1", name: "Shop", user_id: "u1" });
    loadDashboard.mockResolvedValue({
      from: 0,
      to: 1,
      tz: "UTC",
      filters: [],
      includesImported: false,
      stats: { visits: 3 },
      previousStats: { visits: 1 },
      breakdowns: {
        pages: {
          unit: "views",
          rows: Array.from({ length: 15 }, (_, i) => {
            return { element: `/${i}` };
          }),
        },
      },
      events: [],
      funnels: [],
    });

    const { result } = await rpc("tools/call", {
      name: "get_stats",
      arguments: { site_id: "w1", period: "24h" },
    });

    const output = result?.structuredContent as {
      stats: unknown;
      breakdowns: { pages: { rows: unknown[] } };
    };

    expect(String(loadDashboard.mock.calls[0][1])).toContain("range=LAST_24_HOURS");
    expect(output.stats).toEqual({ visits: 3 });
    expect(output.breakdowns.pages.rows).toHaveLength(10);
  });

  it("rejects batches and unknown methods", async () => {
    expect((await post([{ jsonrpc: "2.0", id: 1, method: "ping" }])).status).toBe(400);
    expect((await rpc("resources/list")).error).toMatchObject({ code: -32_601 });
  });
});
