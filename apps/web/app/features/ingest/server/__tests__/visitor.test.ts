import { afterEach, describe, expect, it, vi } from "vitest";
import { SESSION_WINDOW_MS, visitorId } from "../visitor.server";

const headers = (init: Record<string, string>) => {
  return new Headers(init);
};

const CLIENT = headers({
  "x-forwarded-for": "203.0.113.7",
  "user-agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
});

const NOON = new Date("2026-08-04T12:00:00.000Z");

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("visitorId", () => {
  it("is 22 url-safe characters", () => {
    expect(visitorId(CLIENT, "site", NOON)).toMatch(/^[\w-]{22}$/);
  });

  it("is stable across a UTC day and rotates at midnight", () => {
    const open = new Date("2026-08-04T00:00:00.000Z");
    const close = new Date("2026-08-04T23:59:59.999Z");
    const next = new Date("2026-08-05T00:00:00.000Z");

    expect(visitorId(CLIENT, "site", open)).toBe(visitorId(CLIENT, "site", close));
    expect(visitorId(CLIENT, "site", next)).not.toBe(visitorId(CLIENT, "site", close));
  });

  it("separates websites, addresses and user agents", () => {
    const base = visitorId(CLIENT, "site", NOON);

    const elsewhere = headers({
      "x-forwarded-for": "203.0.113.8",
      "user-agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)",
    });

    const other = headers({
      "x-forwarded-for": "203.0.113.7",
      "user-agent": "Mozilla/5.0 (X11; Linux x86_64)",
    });

    expect(visitorId(CLIENT, "other-site", NOON)).not.toBe(base);
    expect(visitorId(elsewhere, "site", NOON)).not.toBe(base);
    expect(visitorId(other, "site", NOON)).not.toBe(base);
  });

  it("cannot be split into fresh visitors by a forged forwarding header", () => {
    const forge = (spoof: string) => {
      return visitorId(
        headers({
          "cf-connecting-ip": "203.0.113.7",
          "x-forwarded-for": `${spoof}, 203.0.113.7`,
          "user-agent": "Mozilla/5.0 Chrome/140",
        }),
        "site",
        NOON,
      );
    };

    expect(forge("9.9.9.1")).toBe(forge("9.9.9.2"));
    expect(forge("9.9.9.1")).toBe(forge("9.9.9.3"));
  });

  it("does not leak the address it was derived from", () => {
    expect(visitorId(CLIENT, "site", NOON)).not.toContain("203.0.113");
  });

  it("still identifies a reader behind a proxy that forwards nothing", () => {
    const bare = headers({ "user-agent": "Mozilla/5.0" });

    expect(visitorId(bare, "site", NOON)).toBe(visitorId(bare, "site", NOON));
  });

  it("keys the digest on the salt", async () => {
    vi.stubEnv("AURORA_SALT", "a-different-salt");
    vi.resetModules();

    const other = await import("../visitor.server");

    expect(other.visitorId(CLIENT, "site", NOON)).not.toBe(visitorId(CLIENT, "site", NOON));
  });
});

describe("configuration", () => {
  it("refuses to boot in production without a salt", async () => {
    vi.stubEnv("NODE_ENV", "production");
    // Production also needs the address header named; see client-ip.server.ts.
    vi.stubEnv("AURORA_IP_HEADER", "x-forwarded-for");
    vi.stubEnv("AURORA_SALT", "");
    vi.resetModules();

    await expect(import("../visitor.server")).rejects.toThrow(/AURORA_SALT/);
  });

  it("boots in production once a salt is configured", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("AURORA_IP_HEADER", "x-forwarded-for");
    vi.stubEnv("AURORA_SALT", "a-configured-salt");
    vi.resetModules();

    await expect(import("../visitor.server")).resolves.toBeDefined();
  });
});

describe("SESSION_WINDOW_MS", () => {
  it("is the 30 minutes the dashboard's session figures assume", () => {
    expect(SESSION_WINDOW_MS).toBe(1_800_000);
  });
});
