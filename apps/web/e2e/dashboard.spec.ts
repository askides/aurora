import { readFile } from "node:fs/promises";
import { cells, panel, row, stat } from "./support/dashboard";
import { dashboardUrl, expect, test, type Visitor } from "./support/fixtures";

/** Two visitors from different places and sources, on different pages. */
async function traffic(visitor: (options?: { country?: string }) => Promise<Visitor>) {
  const german = await visitor({ country: "DE" });

  await german.visit("/?utm_source=newsletter");
  await german.expectBeacon(() => {
    return german.page.getByRole("link", { name: "Pricing" }).click();
  }, "pageview");

  const french = await visitor({ country: "FR" });

  await french.visit("/blog/hello-world", { referer: "https://news.ycombinator.com/" });
}

test.describe("dashboard", () => {
  test("filters everything by a row clicked in any panel", async ({ page, site, visitor }) => {
    await traffic(visitor);
    await page.goto(dashboardUrl(site));
    await expect(stat(page, "Pageviews")).toHaveText("3");

    await row(panel(page, "Countries: Country"), "France").getByRole("button").click();

    await expect(page).toHaveURL(/country=FR/);
    await expect(page.getByLabel("Active filters")).toContainText("Country");
    await expect(stat(page, "Pageviews")).toHaveText("1");
    await expect(cells(panel(page, "Pages: Top"), "/blog/hello-world")).toHaveText(["1", "1"]);
    await expect(row(panel(page, "Pages: Top"), "/pricing")).toHaveCount(0);

    // Filters live in the URL, so a reload or a shared link keeps them.
    await page.reload();
    await expect(stat(page, "Pageviews")).toHaveText("1");

    await page.getByRole("button", { name: "Remove the Country filter" }).click();
    await expect(page).not.toHaveURL(/country=/);
    await expect(stat(page, "Pageviews")).toHaveText("3");
  });

  test("stacks filters and clears them all at once", async ({ page, site, visitor }) => {
    await traffic(visitor);
    await page.goto(dashboardUrl(site));

    await row(panel(page, "Countries: Country"), "Germany").getByRole("button").click();
    await expect(stat(page, "Pageviews")).toHaveText("2");

    await row(panel(page, "Pages: Top"), "/pricing").getByRole("button").click();
    await expect(stat(page, "Pageviews")).toHaveText("1");
    await expect(page).toHaveURL(/country=DE/);
    await expect(page).toHaveURL(/page=%2Fpricing/);

    await page.getByRole("button", { name: "Clear all" }).click();
    await expect(stat(page, "Pageviews")).toHaveText("3");
    await expect(page.getByLabel("Active filters")).toHaveCount(0);
  });

  test("keeps every page of a visit when filtering by how it arrived", async ({
    page,
    site,
    visitor,
  }) => {
    await traffic(visitor);
    await page.goto(dashboardUrl(site));

    await row(panel(page, "Campaigns: Source"), "newsletter").getByRole("button").click();

    // The newsletter visit landed on / and went on to /pricing: both count.
    await expect(stat(page, "Pageviews")).toHaveText("2");
    await expect(cells(panel(page, "Pages: Top"), "/pricing")).toHaveText(["1", "1"]);
  });

  test("switches the range and keeps it in the URL", async ({ page, site, visitor }) => {
    await traffic(visitor);
    await page.goto(dashboardUrl(site));

    const ranges = page.getByRole("group", { name: "Date range" });

    await expect(ranges.getByRole("button", { name: "Last 24 hours" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    for (const name of ["Last 7 days", "Last 30 days"]) {
      await ranges.getByRole("button", { name }).click();
      await expect(ranges.getByRole("button", { name })).toHaveAttribute("aria-pressed", "true");
      // Today's traffic is in every range.
      await expect(stat(page, "Pageviews")).toHaveText("3");
    }

    await expect(page).toHaveURL(/range=/);

    await page.reload();
    await expect(ranges.getByRole("button", { name: "Last 30 days" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  test("picks a custom range of days", async ({ page, site, visitor }) => {
    await traffic(visitor);

    const ranges = page.getByRole("group", { name: "Date range" });

    // A range that ended before today has none of today's traffic.
    await page.goto(
      dashboardUrl(site, {
        from: String(Date.UTC(2024, 0, 1)),
        to: String(Date.UTC(2024, 0, 31)),
      }),
    );
    // The picker's button names the days it covers.
    await expect(ranges.getByRole("button", { name: "Jan 1 – Jan 30" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(stat(page, "Pageviews")).toHaveText("0");

    // Picked on the calendar, the address names the days, the last one included.
    await ranges.getByRole("button", { name: "Jan 1 – Jan 30" }).click();
    await page.getByRole("button", { name: /January 12th, 2024/ }).click();
    await page.getByRole("button", { name: "Apply" }).click();
    await expect(page).toHaveURL(/from=2024-01-01&to=2024-01-12/);
    await expect(ranges.getByRole("button", { name: "Jan 1 – Jan 12" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    // One that reaches today has all of it.
    await page.goto(
      dashboardUrl(site, {
        from: String(Date.now() - 3 * 24 * 60 * 60 * 1000),
        to: String(Date.now() + 60 * 60 * 1000),
      }),
    );
    await expect(stat(page, "Pageviews")).toHaveText("3");
  });

  test("plots another metric and the previous period on the chart", async ({
    page,
    site,
    visitor,
  }) => {
    await traffic(visitor);
    await page.goto(dashboardUrl(site));

    const metrics = page.getByRole("group", { name: "Chart metric" });

    await metrics.getByRole("button", { name: "Sessions" }).click();
    await expect(metrics.getByRole("button", { name: "Sessions" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(page).toHaveURL(/metric=sessions/);
    await expect(page.getByRole("application", { name: /^Sessions per hour/ })).toBeVisible();

    await page.getByRole("button", { name: "Compare" }).click();
    await expect(page).toHaveURL(/compare=previous/);
  });

  test("shows the dashboard in another time zone", async ({ page, site, visitor }) => {
    await traffic(visitor);
    await page.goto(dashboardUrl(site));

    await page.getByRole("combobox").click();
    await page.getByPlaceholder("Search time zones").fill("Tokyo");
    await page.getByRole("option", { name: /Tokyo/ }).click();

    await expect(page).toHaveURL(/tz=Asia%2FTokyo/);
    await expect(stat(page, "Pageviews")).toHaveText("3");
  });

  test("exports the view on screen as CSV", async ({ page, site, visitor }) => {
    await traffic(visitor);
    await page.goto(dashboardUrl(site, { country: "DE" }));

    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("link", { name: "Export CSV" }).click(),
    ]);

    expect(download.suggestedFilename()).toMatch(/\.csv$/);

    const csv = await readFile(await download.path(), "utf8");

    expect(csv).toContain("/pricing");
    // The filter on screen applies to the file too.
    expect(csv).not.toContain("/blog/hello-world");
  });

  test("saves filters as a segment and applies it again", async ({ page, site, visitor }) => {
    await traffic(visitor);
    await page.goto(dashboardUrl(site, { country: "FR" }));
    await expect(stat(page, "Pageviews")).toHaveText("1");

    await page.getByRole("button", { name: "Segments" }).click();
    await page.getByLabel("Segment name").fill("French visitors");
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByRole("button", { name: "French visitors", exact: true })).toBeVisible();

    await page.goto(dashboardUrl(site));
    await expect(stat(page, "Pageviews")).toHaveText("3");

    await page.getByRole("button", { name: "Segments" }).click();
    await page.getByRole("button", { name: "French visitors", exact: true }).click();

    await expect(page).toHaveURL(/country=FR/);
    await expect(stat(page, "Pageviews")).toHaveText("1");

    // The menu stays open after applying, so it can be deleted from there.
    await page.getByRole("button", { name: "Delete the French visitors segment" }).click();
    await expect(page.getByRole("button", { name: "French visitors", exact: true })).toHaveCount(0);
  });

  test("pins a note to a day on the chart", async ({ page, site, visitor }) => {
    await traffic(visitor);
    await page.goto(dashboardUrl(site, { range: "LAST_7_DAYS" }));

    await page.getByRole("button", { name: "Note", exact: true }).click();
    await page.getByLabel("Note", { exact: true }).fill("Launched the new pricing page");
    await page.getByRole("button", { name: "Add note" }).click();

    await expect(page.getByText("Launched the new pricing page")).toBeVisible();

    await page.reload();
    await expect(page.getByText("Launched the new pricing page")).toBeVisible();

    await page
      .getByRole("button", { name: 'Delete the note "Launched the new pricing page"' })
      .click();
    await expect(page.getByText("Launched the new pricing page")).toHaveCount(0);
  });
});
