import type { Page } from "@playwright/test";
import { stat } from "./support/dashboard";
import { SITE_URL } from "./support/env";
import { Visitor, createSite, expect, test } from "./support/fixtures";

/** The path of the public link the settings page shows. */
async function sharePath(page: Page) {
  const link = await page.getByLabel("Public link").inputValue();

  return new URL(link).pathname;
}

test.describe("public dashboards", () => {
  test("shares a site's dashboard read-only with anyone who has the link", async ({
    page,
    site,
    visitor,
    device,
  }) => {
    await (await visitor()).visit("/pricing");

    await page.goto(`/websites/${site.id}/edit`);
    await page.getByRole("switch").first().click();
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText("Changes saved")).toBeVisible();

    const shared = await sharePath(page);

    // The link does not carry the site id, which the tracking snippet prints.
    expect(shared).toMatch(/^\/share\/[\w-]{20,}$/);
    expect(shared).not.toContain(site.id);

    const stranger = await device();

    await stranger.goto(shared);
    await expect(stranger.getByRole("heading", { name: site.name })).toBeVisible();
    await expect(stat(stranger, "Pageviews")).toHaveText("1");

    // Read-only: nothing to change and no way into the settings.
    await expect(stranger.getByRole("link", { name: "Settings" })).toHaveCount(0);
    await expect(stranger.getByRole("button", { name: "Note", exact: true })).toHaveCount(0);

    // The CSV export is public along with the dashboard.
    const csv = await stranger.request.get(`${shared}/export.csv?tz=UTC`);

    expect(csv.status()).toBe(200);
    expect(await csv.text()).toContain("/pricing");

    // The address built from the site id is gone, and the id opens no export.
    expect((await stranger.request.get(`/websites/${site.id}/s/analytics`)).status()).toBe(404);
    expect(
      (await stranger.request.get(`/websites/${site.id}/export.csv`, { maxRedirects: 0 })).status(),
    ).toBeGreaterThanOrEqual(300);
  });

  test("stops an old link working once a new one is made or sharing is off", async ({
    page,
    account,
    device,
  }) => {
    expect(account.email).toBeTruthy();

    const site = await createSite(page.request, { isPublic: true });

    await page.goto(`/websites/${site.id}/edit`);

    const first = await sharePath(page);
    const stranger = await device();

    expect((await stranger.request.get(first)).status()).toBe(200);

    await page.getByRole("button", { name: "Make a new link" }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Make a new link" }).click();
    await expect(page.getByText("New link made")).toBeVisible();

    const second = await sharePath(page);

    expect(second).not.toBe(first);
    expect((await stranger.request.get(first)).status()).toBe(404);
    expect((await stranger.request.get(second)).status()).toBe(200);

    await page.getByRole("switch").first().click();
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText("Changes saved")).toBeVisible();
    expect((await stranger.request.get(second)).status()).toBe(404);
  });

  test("keeps a private site's dashboard behind sign-in", async ({ site, device }) => {
    const stranger = await device();

    for (const path of [`/websites/${site.id}/analytics`, `/websites/${site.id}/export.csv`]) {
      const response = await stranger.request.get(path, { maxRedirects: 0 });

      expect(response.status(), path).toBeGreaterThanOrEqual(300);
      expect(await response.text(), path).not.toContain(site.name);
    }
  });

  test("embeds a public dashboard in another site with the snippet from settings", async ({
    page,
    account,
    browser,
  }) => {
    expect(account.email).toBeTruthy();

    const site = await createSite(page.request, { isPublic: true });

    await page.goto(`/websites/${site.id}/edit`);

    const snippet = await page.getByText("<iframe data-aurora-embed").textContent();

    expect(snippet).toContain(`${await sharePath(page)}?embed=true`);

    const host = await Visitor.open(browser, site);

    await host.serve("/stats", `<!doctype html><h1>Our numbers</h1>${snippet}`);
    await host.page.goto(`${SITE_URL}/stats`);

    const frame = host.page.frameLocator("iframe[data-aurora-embed]");

    await expect(stat(frame, "Pageviews")).toHaveText("0");
    // Embedded without Aurora's own header and navigation.
    await expect(frame.getByRole("link", { name: "Aurora on GitHub" })).toHaveCount(0);

    // The iframe is resized to the dashboard's height.
    await expect
      .poll(async () => {
        return host.page.locator("iframe[data-aurora-embed]").evaluate((iframe) => {
          return (iframe as HTMLIFrameElement).style.height;
        });
      })
      .not.toBe("1600px");

    await host.context.close();
  });

  test("refuses to be framed anywhere but the public embed", async ({ page, site }) => {
    const response = await page.goto(`/websites/${site.id}/analytics`);
    const headers = response!.headers();

    expect(headers["x-frame-options"] ?? headers["content-security-policy"] ?? "").toMatch(
      /DENY|frame-ancestors 'none'/i,
    );
  });
});
