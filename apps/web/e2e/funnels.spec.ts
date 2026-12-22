import { dashboardUrl, expect, test } from "./support/fixtures";

test.describe("funnels", () => {
  test("shows how many visits reached each step, in order", async ({ page, site, visitor }) => {
    await page.goto(`/websites/${site.id}/edit?section=funnels`);
    await page.getByLabel("Name", { exact: true }).fill("Signup");
    await page.getByLabel("Steps").fill("/\n/pricing\nsignup");
    await page.getByRole("button", { name: "Add funnel" }).click();
    await expect(page.getByRole("button", { name: "Delete the Signup funnel" })).toBeVisible();

    // All the way through.
    const convert = await visitor();

    await convert.visit("/");
    await convert.visit("/pricing");
    await convert.expectBeacon(() => {
      return convert.page.getByRole("button", { name: "Sign up" }).click();
    }, "event");

    // Gave up on the pricing page.
    const browse = await visitor();

    await browse.visit("/");
    await browse.visit("/pricing");

    // Never saw the first step, so is not in the funnel.
    await (await visitor()).visit("/pricing");

    // Steps out of order do not count as progress.
    const backwards = await visitor();

    await backwards.visit("/pricing");
    await backwards.visit("/");

    await page.goto(dashboardUrl(site));

    const steps = page.getByRole("listitem").filter({ hasText: /^\d\./ });

    await expect(steps).toHaveCount(3);
    await expect(steps.nth(0)).toContainText("Visited /");
    await expect(steps.nth(0)).toContainText("3");
    await expect(steps.nth(1)).toContainText("Visited /pricing");
    await expect(steps.nth(1)).toContainText("2");
    await expect(steps.nth(2)).toContainText("Completed signup");
    await expect(steps.nth(2)).toContainText("1");
  });

  test("checks the steps and removes a funnel", async ({ page, site }) => {
    await page.goto(`/websites/${site.id}/edit?section=funnels`);

    await page.getByLabel("Name", { exact: true }).fill("Too short");
    await page.getByLabel("Steps").fill("/pricing");
    await page.getByRole("button", { name: "Add funnel" }).click();
    await expect(page.getByText("A funnel needs at least 2 steps, one per line.")).toBeVisible();

    await page.getByLabel("Name", { exact: true }).fill("Blog");
    await page.getByLabel("Steps").fill("/blog/*\n/pricing");
    await page.getByRole("button", { name: "Add funnel" }).click();
    await expect(page.getByRole("button", { name: "Delete the Blog funnel" })).toBeVisible();

    await page.getByRole("button", { name: "Delete the Blog funnel" }).click();
    await expect(page.getByRole("button", { name: "Delete the Blog funnel" })).toHaveCount(0);

    await page.goto(dashboardUrl(site));
    await expect(page.getByText("Funnels", { exact: true })).toHaveCount(0);
  });
});
