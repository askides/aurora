import type { Page } from "@playwright/test";
import { expect, test } from "./support/fixtures";

/** Creates an invite link on the site's settings page and returns it. */
async function invite(page: Page, siteId: string, label: string, role: "Viewer" | "Admin") {
  await page.goto(`/websites/${siteId}/edit?section=members`);
  await page.getByLabel("Who the invitation is for").fill(label);
  await page.getByLabel("Role", { exact: true }).selectOption({ label: role });
  await page.getByRole("button", { name: "Create invite link" }).click();

  const link = page.locator("code").filter({ hasText: "/invite/" });

  await expect(link).toBeVisible();

  return (await link.textContent())!;
}

/** Opens an invite link signed in and accepts it. */
async function accept(page: Page, link: string, siteId: string) {
  await page.goto(link);
  await page.getByRole("button", { name: "Accept invitation" }).click();
  await expect(page).toHaveURL(new RegExp(`/websites/${siteId}/analytics`));
}

test.describe("sharing a site", () => {
  test("invites a viewer who signs up from the link and sees only the dashboard", async ({
    page,
    site,
    device,
  }) => {
    const link = await invite(page, site.id, "Marketing", "Viewer");

    // Someone without an account opens the link.
    const guest = await device();

    await guest.goto(link);
    await expect(guest.getByRole("heading", { name: `Join ${site.name}` })).toBeVisible();
    await expect(guest.getByText("You've been invited as a viewer.")).toBeVisible();

    await guest.getByRole("link", { name: "Create an account" }).click();
    await guest.getByLabel("First name").fill("Mara");
    await guest.getByLabel("Last name").fill("Viewer");
    await guest.getByLabel("Email").fill(`mara.${Date.now()}@example.com`);
    await guest.getByLabel("Password", { exact: true }).fill("viewer-password");
    await guest.getByLabel("Repeat password").fill("viewer-password");
    await guest.getByRole("button", { name: "Create account" }).click();

    // Back on the invitation, now signed in.
    await expect(guest).toHaveURL(new URL(link).pathname);
    await guest.getByRole("button", { name: "Accept invitation" }).click();
    await expect(guest).toHaveURL(new RegExp(`/websites/${site.id}/analytics`));
    await expect(guest.getByRole("heading", { name: site.name, level: 1 })).toBeVisible();

    // A viewer gets the dashboard and nothing that changes the site.
    await guest.goto("/");
    await expect(guest.getByRole("row", { name: new RegExp(site.name) })).toContainText(
      "shared with you",
    );
    await guest.getByRole("button", { name: "Website actions" }).click();
    await expect(guest.getByRole("menuitem", { name: "View analytics" })).toBeVisible();
    await expect(guest.getByRole("menuitem", { name: "Settings" })).toHaveCount(0);

    const settings = await guest.goto(`/websites/${site.id}/edit`);

    expect(settings?.status()).toBe(403);

    // The owner sees the new member.
    await page.reload();
    await expect(page.getByRole("main")).toContainText("Mara Viewer");

    // The link worked once.
    const latecomer = await device();

    await latecomer.goto(link);
    await expect(
      latecomer.getByRole("heading", { name: "This invitation has expired" }),
    ).toBeVisible();
  });

  test("gives an admin the settings but not the site itself", async ({ page, site, otherUser }) => {
    const link = await invite(page, site.id, "Co-founder", "Admin");
    const { account: admin, page: adminPage } = await otherUser();

    await adminPage.goto(link);
    await expect(adminPage.getByText("You've been invited as an admin.")).toBeVisible();
    await accept(adminPage, link, site.id);

    await adminPage.goto(`/websites/${site.id}/edit`);
    await expect(adminPage.getByRole("button", { name: "Save changes" })).toBeVisible();
    await expect(adminPage.getByRole("button", { name: "Delete website" })).toHaveCount(0);

    // The owner turns them into a viewer, and the settings close to them.
    await page.reload();
    await page.getByLabel(`Role of ${admin.name}`).selectOption({ label: "Viewer" });
    await expect
      .poll(async () => {
        return (await adminPage.request.get(`/websites/${site.id}/edit`)).status();
      })
      .toBe(403);

    // Then removes them, and the dashboard closes too.
    await page.reload();
    await page.getByRole("button", { name: `Remove ${admin.name}` }).click();
    await expect(page.getByRole("main")).not.toContainText(admin.email);

    const dashboard = await adminPage.goto(`/websites/${site.id}/analytics`);

    expect(dashboard?.status()).toBe(403);
  });

  test("lets a member leave a site", async ({ page, site, otherUser }) => {
    const link = await invite(page, site.id, "Contractor", "Admin");
    const { page: memberPage } = await otherUser();

    await accept(memberPage, link, site.id);
    await memberPage.goto(`/websites/${site.id}/edit?section=members`);

    await memberPage.getByRole("button", { name: "Leave this site" }).click();
    await expect
      .poll(async () => {
        return (await memberPage.request.get(`/websites/${site.id}/analytics`)).status();
      })
      .toBe(403);
  });

  test("revokes an invitation before it is used", async ({ page, site, device }) => {
    const link = await invite(page, site.id, "Intern", "Viewer");

    await page.reload();
    await page.getByRole("button", { name: "Revoke the invitation for Intern" }).click();
    await expect(
      page.getByRole("button", { name: "Revoke the invitation for Intern" }),
    ).toHaveCount(0);

    const guest = await device();

    await guest.goto(link);
    await expect(guest.getByRole("heading", { name: "This invitation has expired" })).toBeVisible();
  });

  test("transfers ownership to an admin", async ({ page, site, account, otherUser }) => {
    const link = await invite(page, site.id, "Successor", "Admin");
    const { account: successor, page: successorPage } = await otherUser();

    await accept(successorPage, link, site.id);

    await page.reload();
    await page.getByLabel("New owner").selectOption({
      label: `${successor.name} (${successor.email})`,
    });
    await page.getByRole("button", { name: "Transfer", exact: true }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Transfer" }).click();
    await expect(page.getByRole("alertdialog")).toBeHidden();

    // The new owner can delete the site; the old one no longer can.
    await successorPage.goto(`/websites/${site.id}/edit`);
    await expect(successorPage.getByRole("button", { name: "Delete website" })).toBeVisible();

    await page.goto(`/websites/${site.id}/edit`);
    // The old owner stays on as an admin.
    await expect(page.getByRole("button", { name: "Delete website" })).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Save changes" })).toBeVisible();
    await page.getByRole("link", { name: "Members" }).click();
    await expect(page.getByRole("main")).toContainText(account.email);
  });
});
