import { APP_URL } from "./support/env";
import { createSite, expect, test } from "./support/fixtures";

test.describe("websites", () => {
  test("adds a website from the empty state and opens its dashboard", async ({ page, account }) => {
    expect(account.email).toBeTruthy();

    await page.goto("/");
    await page.getByRole("main").getByRole("button", { name: "Add website" }).last().click();

    const sheet = page.getByRole("dialog", { name: "Add website" });

    await sheet.getByLabel("Website name").fill("Docs");
    await sheet.getByLabel("Website URL").fill("docs.example");
    await sheet.getByRole("button", { name: "Add website" }).click();

    await expect(sheet).toBeHidden();

    const row = page.getByRole("row", { name: /Docs docs\.example/ });

    await expect(row).toContainText("Waiting for data");
    await expect(row).toContainText("Private");

    await row.getByRole("link", { name: "Docs", exact: true }).click();
    await expect(page).toHaveURL(/\/websites\/[^/]+\/analytics/);
    await expect(page.getByRole("heading", { name: "Docs", level: 1 })).toBeVisible();
    await expect(page.getByText("No pageviews in this range")).toBeVisible();
  });

  test("lists every site in the sidebar and the switcher", async ({ page, account }) => {
    expect(account.email).toBeTruthy();

    const first = await createSite(page.request, { name: "Blog" });
    const second = await createSite(page.request, { name: "Store" });

    await page.goto("/");

    for (const site of [first, second]) {
      await expect(
        page.getByRole("main").getByRole("link", { name: site.name, exact: true }),
      ).toHaveAttribute("href", `/websites/${site.id}/analytics`);
    }
  });

  test("edits a website's name, address and visibility", async ({ page, site }) => {
    await page.goto(`/websites/${site.id}/edit`);

    await page.getByLabel("Website name").fill("Renamed shop");
    await page.getByLabel("Website URL").fill("renamed.example");
    await page.getByRole("switch").first().click();
    await page.getByRole("button", { name: "Save changes" }).click();

    await expect(page.getByText("Changes saved")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Renamed shop", level: 1 })).toBeVisible();

    await page.reload();
    await expect(page.getByLabel("Website name")).toHaveValue("Renamed shop");
    await expect(page.getByLabel("Website URL")).toHaveValue("renamed.example");

    await page.goto("/");

    const row = page.getByRole("row", { name: /Renamed shop/ });

    await expect(row).toContainText("renamed.example");
    await expect(row).toContainText("Public");
  });

  test("refuses to save a website without a name", async ({ page, site }) => {
    await page.goto(`/websites/${site.id}/edit`);

    // Past the browser's own `required` check, to reach the server's.
    await page.getByLabel("Website name").evaluate((input) => {
      input.removeAttribute("required");
    });
    await page.getByLabel("Website name").fill("");
    await page.getByRole("button", { name: "Save changes" }).click();

    await expect(page.getByText("Name is required")).toBeVisible();
  });

  test("shows the tracking snippet for the site", async ({ page, site }) => {
    await page.goto(`/websites/${site.id}/edit?section=tracking`);

    await expect(page.getByText("Tracking snippet")).toBeVisible();
    await expect(page.getByRole("main")).toContainText(
      `<script async defer src="${APP_URL}/tracker.js" aurora-id="${site.id}"></script>`,
    );
  });

  test("deletes a website after confirming", async ({ page, site }) => {
    await page.goto(`/websites/${site.id}/edit`);
    await page.getByRole("button", { name: "Delete website" }).click();

    const dialog = page.getByRole("alertdialog");

    await expect(dialog).toContainText(`${site.name} and every pageview recorded for it`);

    // Cancelling keeps it.
    await dialog.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).toBeHidden();

    await page.getByRole("button", { name: "Delete website" }).click();
    await page
      .getByRole("alertdialog")
      .getByRole("button", { name: "Delete", exact: true })
      .click();

    await expect(page).toHaveURL("/");
    await expect(page.getByRole("main").getByText("No websites yet")).toBeVisible();

    const gone = await page.request.get(`/websites/${site.id}/analytics`);

    expect(gone.status()).toBe(404);
  });

  test("keeps one person's sites away from another", async ({ site, otherUser }) => {
    const { page } = await otherUser();

    for (const path of [`/websites/${site.id}/analytics`, `/websites/${site.id}/edit`]) {
      const response = await page.goto(path);

      expect(response?.status(), path).toBe(403);
    }

    await page.goto("/");
    await expect(page.getByRole("main").getByText(site.name)).toHaveCount(0);
  });
});

test("shows a not-found page for an address that leads nowhere", async ({ page, account }) => {
  expect(account.email).toBeTruthy();

  const response = await page.goto("/no/such/page");

  expect(response?.status()).toBe(404);
  await page
    .getByRole("link", { name: /websites/i })
    .first()
    .click();
  await expect(page).toHaveURL("/");
});
