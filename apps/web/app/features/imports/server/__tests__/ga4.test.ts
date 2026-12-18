import { createVerify, generateKeyPairSync } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchGa4, parseServiceAccount } from "../ga4.server";

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });

const key = {
  client_email: "aurora@project.iam.gserviceaccount.com",
  private_key: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
};

const row = (dimensions: string[], metrics: number[]) => {
  return {
    dimensionValues: dimensions.map((value) => {
      return { value };
    }),
    metricValues: metrics.map((value) => {
      return { value: String(value) };
    }),
  };
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("parseServiceAccount", () => {
  it("keeps the two fields it needs and rejects anything else", () => {
    expect(parseServiceAccount(JSON.stringify({ ...key, type: "service_account" }))).toEqual(key);
    expect(parseServiceAccount("{}")).toBeNull();
    expect(parseServiceAccount("not json")).toBeNull();
  });
});

describe("fetchGa4", () => {
  it("signs a token request and maps the three reports", async () => {
    const reports: Record<string, unknown> = {};
    let signed: { valid: boolean; claims: unknown } | undefined;

    const fetch = vi.fn(async (url: string, init: RequestInit) => {
      if (url.endsWith("/token")) {
        const assertion = new URLSearchParams(String(init.body)).get("assertion")!;
        const [header, claims, signature] = assertion.split(".");

        const valid = createVerify("RSA-SHA256")
          .update(`${header}.${claims}`)
          .verify(publicKey, Buffer.from(signature, "base64url"));

        signed = { valid, claims: JSON.parse(Buffer.from(claims, "base64url").toString()) };

        return Response.json({ access_token: "token" });
      }

      const body = JSON.parse(String(init.body)) as { dimensions: { name: string }[] };

      const names = body.dimensions
        .map((dimension) => {
          return dimension.name;
        })
        .join(",");

      reports[names] = (init.headers as Record<string, string>).authorization;

      const rows = {
        date: [row(["20260102"], [10, 30, 12, 8, 600])],
        "date,pagePath": [row(["20260102", "/pricing"], [20, 9])],
        "date,sessionSource": [row(["20260102", "(direct)"], [7])],
      }[names];

      return Response.json({ rows, rowCount: rows?.length });
    });

    vi.stubGlobal("fetch", fetch);

    const data = await fetchGa4(key, "123", { startDate: "2026-01-01", endDate: "2026-01-31" });

    expect(signed).toEqual({
      valid: true,
      claims: expect.objectContaining({
        iss: key.client_email,
        scope: "https://www.googleapis.com/auth/analytics.readonly",
      }),
    });
    expect(Object.values(reports)).toEqual(["Bearer token", "Bearer token", "Bearer token"]);
    expect(data).toEqual({
      days: [
        {
          date: "2026-01-02",
          visitors: 10,
          pageviews: 30,
          sessions: 12,
          bounces: 4,
          duration: 600_000,
        },
      ],
      rows: [
        { date: "2026-01-02", kind: "page", element: "/pricing", count: 20, visitors: 9 },
        { date: "2026-01-02", kind: "source", element: "", count: 7, visitors: 7 },
      ],
    });
  });

  it("passes Google's own reason along when a report is refused", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        return url.endsWith("/token")
          ? Response.json({ access_token: "token" })
          : Response.json(
              { error: { message: "User does not have sufficient permissions" } },
              { status: 403 },
            );
      }),
    );

    await expect(
      fetchGa4(key, "123", { startDate: "2026-01-01", endDate: "2026-01-31" }),
    ).rejects.toThrow("User does not have sufficient permissions");
  });
});
