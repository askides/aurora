import { cells, panel, stat } from "./support/dashboard";
import { dashboardUrl, expect, test } from "./support/fixtures";

const MARCH_2024 = {
  from: String(Date.UTC(2024, 2, 1)),
  to: String(Date.UTC(2024, 2, 31)),
};

test.describe("importing history", () => {
  test("adds daily totals, pages and sources from CSV files to the dashboard", async ({
    page,
    site,
  }) => {
    await page.goto(`/websites/${site.id}/edit?section=import`);
    await page.getByLabel("CSV files").setInputFiles([
      {
        name: "totals.csv",
        mimeType: "text/csv",
        buffer: Buffer.from("date,visitors,pageviews\n2024-03-01,10,25\n2024-03-02,5,12\n"),
      },
      {
        name: "pages.csv",
        mimeType: "text/csv",
        buffer: Buffer.from(
          "date,path,pageviews,visitors\n2024-03-01,/old-landing,20,8\n2024-03-02,/old-landing,9,4\n",
        ),
      },
      {
        name: "sources.csv",
        mimeType: "text/csv",
        buffer: Buffer.from("date,source,visitors\n2024-03-01,legacy.example,6\n"),
      },
    ]);
    await page.getByRole("button", { name: "Import CSV" }).click();
    await expect(page.getByRole("button", { name: /Delete the import/ })).toBeVisible();

    await page.goto(dashboardUrl(site, MARCH_2024));
    await expect(stat(page, "Pageviews")).toHaveText("37");
    await expect(stat(page, "Daily Visitors")).toHaveText("15");
    await expect(cells(panel(page, "Pages: Top"), "/old-landing")).toHaveText(["29", "12"]);

    await page.getByRole("tab", { name: "Referrer" }).click();
    await expect(panel(page, "Sources: Referrer")).toContainText("legacy.example");

    // Imported days are totals: they cannot be split by a filter.
    await page.goto(dashboardUrl(site, { ...MARCH_2024, country: "DE" }));
    await expect(stat(page, "Pageviews")).toHaveText("0");

    // Deleting the import takes the figures away again.
    await page.goto(`/websites/${site.id}/edit?section=import`);
    await page.getByRole("button", { name: /Delete the import/ }).click();
    await expect(page.getByRole("button", { name: /Delete the import/ })).toHaveCount(0);

    await page.goto(dashboardUrl(site, MARCH_2024));
    await expect(stat(page, "Pageviews")).toHaveText("0");
  });

  test("explains a CSV it cannot read", async ({ page, site }) => {
    await page.goto(`/websites/${site.id}/edit?section=import`);
    await page.getByLabel("CSV files").setInputFiles({
      name: "nonsense.csv",
      mimeType: "text/csv",
      buffer: Buffer.from("colour,shape\nred,square\n"),
    });
    await page.getByRole("button", { name: "Import CSV" }).click();

    await expect(
      page.getByText(
        "nonsense.csv: No date column. The first row must name the columns, starting with date.",
      ),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: /Delete the import/ })).toHaveCount(0);
  });
});
