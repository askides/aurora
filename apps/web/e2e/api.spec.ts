import type { Page } from "@playwright/test";
import { APP_URL } from "./support/env";
import { expect, test } from "./support/fixtures";

async function createKey(page: Page, name: string) {
  await page.goto("/account?section=api-keys");
  await page.getByLabel("Key name").fill(name);
  await page.getByRole("button", { name: "Create key" }).click();
  await expect(page.getByText("Copy this key now. It will not be shown again.")).toBeVisible();

  const key = (await page
    .getByText("Copy this key now.")
    .locator("..")
    .locator("code")
    .textContent())!;

  expect(key.length).toBeGreaterThan(20);

  return key;
}

test.describe("stats API", () => {
  test("reads sites and their statistics with a key, until it is revoked", async ({
    page,
    site,
    visitor,
    playwright,
  }) => {
    await (await visitor({ country: "DE" })).visit("/pricing");

    const key = await createKey(page, "Reporting script");
    // A client with no cookies at all: only the key.
    const api = await playwright.request.newContext({ baseURL: APP_URL });
    const auth = { Authorization: `Bearer ${key}` };

    const sites = await api.get("/api/v2/sites", { headers: auth });

    expect(sites.status()).toBe(200);
    expect(await sites.json()).toEqual({
      sites: [{ id: site.id, name: site.name, url: "site.localhost", public: false }],
    });

    const stats = await api.get(`/api/v2/sites/${site.id}/stats?tz=UTC`, { headers: auth });

    expect(stats.status()).toBe(200);

    const body = await stats.json();

    expect(body.site).toEqual({ id: site.id, name: site.name });
    expect(body.window).toMatchObject({ tz: "UTC", range: "LAST_24_HOURS" });
    expect(body.stats).toMatchObject({ pageviews: 1, visitors: 1, sessions: 1, bounce_rate: 1 });
    expect(body.previous).toMatchObject({ pageviews: 0, bounce_rate: null });

    // Each part of the dashboard has its own address.
    const pages = await api.get(`/api/v2/sites/${site.id}/breakdowns/pages?tz=UTC`, {
      headers: auth,
    });

    expect(await pages.json()).toMatchObject({
      dimension: "pages",
      unit: "views",
      rows: [{ value: "/pricing", count: 1, visitors: 1 }],
    });

    const chart = await api.get(`/api/v2/sites/${site.id}/timeseries?tz=UTC&metric=visitors`, {
      headers: auth,
    });

    const { metric, unit, points } = await chart.json();

    expect({ metric, unit }).toEqual({ metric: "visitors", unit: "hour" });
    expect(
      points.reduce((sum: number, point: { value: number }) => {
        return sum + point.value;
      }, 0),
    ).toBe(1);

    for (const part of ["goals", "funnels"]) {
      const response = await api.get(`/api/v2/sites/${site.id}/${part}?tz=UTC`, { headers: auth });

      expect(response.status(), part).toBe(200);
      expect(await response.json(), part).toMatchObject({ [part]: [] });
    }

    // Errors are JSON, and say what would have worked.
    const unknown = await api.get(`/api/v2/sites/${site.id}/breakdowns/nope`, { headers: auth });

    expect(unknown.status()).toBe(404);
    expect((await unknown.json()).error).toContain("entry-pages");

    const badRange = await api.get(`/api/v2/sites/${site.id}/stats?range=1y`, { headers: auth });

    expect(badRange.status()).toBe(400);
    expect(await badRange.json()).toEqual({ error: "range must be 24h, 7d or 30d" });

    // The same query string as the dashboard, filters included.
    const filtered = await api.get(`/api/v2/sites/${site.id}/stats?tz=UTC&country=FR`, {
      headers: auth,
    });

    expect((await filtered.json()).stats).toMatchObject({ pageviews: 0 });

    // The old version is gone.
    expect((await api.get("/api/v1/sites", { headers: auth })).status()).toBe(404);

    // The key's use shows on the account page.
    await page.reload();
    await expect(page.getByText("Reporting script")).toBeVisible();

    await page.getByRole("button", { name: "Revoke the Reporting script key" }).click();
    await expect(page.getByText("Reporting script")).toHaveCount(0);

    expect((await api.get("/api/v2/sites", { headers: auth })).status()).toBe(401);

    await api.dispose();
  });

  test("refuses requests without a valid key", async ({ playwright, site }) => {
    const api = await playwright.request.newContext({ baseURL: APP_URL });

    const attempts: Record<string, string>[] = [{}, { Authorization: "Bearer not-a-real-key" }];

    for (const headers of attempts) {
      expect((await api.get("/api/v2/sites", { headers })).status()).toBe(401);
      expect((await api.get(`/api/v2/sites/${site.id}/stats`, { headers })).status()).toBe(401);
      expect(
        (
          await api.post("/api/mcp", { headers, data: { jsonrpc: "2.0", id: 1, method: "ping" } })
        ).status(),
      ).toBe(401);
    }

    await api.dispose();
  });

  test("does not let a key read another person's site", async ({ site, otherUser, playwright }) => {
    const { page: strangerPage } = await otherUser();
    const key = await createKey(strangerPage, "Nosy");
    const api = await playwright.request.newContext({ baseURL: APP_URL });

    const response = await api.get(`/api/v2/sites/${site.id}/stats`, {
      headers: { Authorization: `Bearer ${key}` },
    });

    expect([403, 404]).toContain(response.status());
    await api.dispose();
  });
});

test.describe("MCP server", () => {
  test("answers an AI assistant's tool calls with the key's sites", async ({
    page,
    site,
    playwright,
  }) => {
    const key = await createKey(page, "Assistant");

    const api = await playwright.request.newContext({
      baseURL: APP_URL,
      extraHTTPHeaders: {
        Authorization: `Bearer ${key}`,
        Accept: "application/json, text/event-stream",
      },
    });

    const init = await api.post("/api/mcp", {
      data: {
        jsonrpc: "2.0",
        id: 1,
        method: "initialize",
        params: {
          protocolVersion: "2025-06-18",
          capabilities: {},
          clientInfo: { name: "e2e", version: "1.0.0" },
        },
      },
    });

    expect(init.status()).toBe(200);
    expect((await init.json()).result.serverInfo.name).toBe("aurora");

    const tools = await api.post("/api/mcp", {
      data: { jsonrpc: "2.0", id: 2, method: "tools/list" },
    });

    const names = (await tools.json()).result.tools.map((tool: { name: string }) => {
      return tool.name;
    });

    expect(names).toEqual(expect.arrayContaining(["list_sites", "get_stats", "get_timeseries"]));

    const call = await api.post("/api/mcp", {
      data: {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name: "list_sites", arguments: {} },
      },
    });

    expect(JSON.stringify(await call.json())).toContain(site.id);

    await api.dispose();
  });
});
