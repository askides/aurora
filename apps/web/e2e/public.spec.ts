import { stat } from "./support/dashboard";
import { SITE_URL } from "./support/env";
import { Visitor, createSite, expect, test } from "./support/fixtures";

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

    const stranger = await device();

    await stranger.goto(`/websites/${site.id}/s/analytics`);
    await expect(stranger.getByRole("heading", { name: site.name })).toBeVisible();
    await expect(stat(stranger, "Pageviews")).toHaveText("1");

    // Read-only: nothing to change and no way into the settings.
    await expect(stranger.getByRole("link", { name: "Settings" })).toHaveCount(0);
    await expect(stranger.getByRole("button", { name: "Note", exact: true })).toHaveCount(0);

    // The CSV export is public along with the dashboard.
    const csv = await stranger.request.get(`/websites/${site.id}/export.csv?tz=UTC`);

    expect(csv.status()).toBe(200);
    expect(await csv.text()).toContain("/pricing");
  });

  test("keeps a private site's dashboard behind sign-in", async ({ site, device }) => {
    const stranger = await device();

    for (const path of [`/websites/${site.id}/s/analytics`, `/websites/${site.id}/export.csv`]) {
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

    expect(snippet).toContain(`/websites/${site.id}/s/analytics?embed=true`);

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
