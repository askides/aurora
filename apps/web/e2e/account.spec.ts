import type { Page } from "@playwright/test";
import { expect, test } from "./support/fixtures";
import { totp } from "./support/totp";

async function signIn(page: Page, email: string, password: string) {
  await page.goto("/signin");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
}

test.describe("account", () => {
  test("updates the profile", async ({ page, account }) => {
    await page.goto("/account");
    await expect(page.getByLabel("Email")).toHaveValue(account.email);

    await page.getByLabel("First name").fill("Grace");
    await page.getByLabel("Last name").fill("Hopper");
    await page.getByRole("button", { name: "Save changes" }).first().click();

    await expect(page.getByText("Account updated")).toBeVisible();
    await expect(page.getByRole("button", { name: "Account menu" })).toContainText("Grace Hopper");

    await page.reload();
    await expect(page.getByLabel("First name")).toHaveValue("Grace");
  });

  test("changes the password and signs out every other session", async ({
    page,
    account,
    device,
  }) => {
    // The same person, signed in on another device.
    const laptop = await device();

    await signIn(laptop, account.email, account.password);
    await expect(laptop).toHaveURL("/");

    await page.goto("/account");
    await page.getByLabel("Current password").fill(account.password);
    await page.getByLabel("New password", { exact: true }).fill("a-brand-new-password");
    await page.getByLabel("Repeat new password").fill("a-brand-new-password");
    await page.getByRole("button", { name: "Save changes" }).first().click();
    await expect(page.getByText("Account updated")).toBeVisible();

    // This session carries on; the other one is signed out.
    await page.goto("/account");
    await expect(page).toHaveURL("/account");
    await laptop.goto("/account");
    await expect(laptop).toHaveURL(/\/signin/);

    // Only the new password works now.
    await signIn(laptop, account.email, account.password);
    await expect(laptop.getByText("Invalid email or password.")).toBeVisible();
    await signIn(laptop, account.email, "a-brand-new-password");
    await expect(laptop).toHaveURL("/");
  });

  test("asks for the current password before the email or password changes", async ({
    page,
    account,
  }) => {
    await page.goto("/account");
    await page.getByLabel("Email").fill(`moved-${account.email}`);
    await page.getByRole("button", { name: "Save changes" }).first().click();
    await expect(
      page.getByText("Enter your current password to change your email or password."),
    ).toBeVisible();

    await page.reload();
    await expect(page.getByLabel("Email")).toHaveValue(account.email);

    await page.getByLabel("Email").fill(`moved-${account.email}`);
    await page.getByLabel("Current password").fill(account.password);
    await page.getByRole("button", { name: "Save changes" }).first().click();
    await expect(page.getByText("Account updated")).toBeVisible();
    await page.reload();
    await expect(page.getByLabel("Email")).toHaveValue(`moved-${account.email}`);
  });

  test("refuses a new password that is not repeated exactly", async ({ page, account }) => {
    expect(account.email).toBeTruthy();

    await page.goto("/account");
    await page.getByLabel("New password", { exact: true }).fill("a-brand-new-password");
    await page.getByLabel("Repeat new password").fill("a-different-password");
    await page.getByRole("button", { name: "Save changes" }).first().click();

    await expect(page.getByText("Passwords do not match.")).toBeVisible();
  });
});

test.describe("two-factor sign-in", () => {
  test("turns on, asks for a code at sign-in, takes a recovery code and turns off", async ({
    page,
    account,
    device,
  }) => {
    await page.goto("/account?section=security");
    await page.getByRole("button", { name: "Set up two-factor sign-in" }).click();
    await expect(
      page.getByRole("img", { name: "QR code for your authenticator app" }),
    ).toBeVisible();

    const secret = (await page
      .locator("code")
      .filter({ hasText: /^[A-Z2-7 ]{20,}$/ })
      .textContent())!;

    // A wrong code does not turn it on.
    await page.getByLabel("Code from your authenticator app").fill("000000");
    await page.getByRole("button", { name: "Turn on" }).click();
    await expect(
      page.getByText("That code didn't match. Check the time on your phone", { exact: false }),
    ).toBeVisible();

    // Each code works once, so every step below uses a different one.
    await page.getByLabel("Code from your authenticator app").fill(totp(secret, -1));
    await page.getByRole("button", { name: "Turn on" }).click();

    await expect(page.getByText("Save these recovery codes somewhere safe.")).toBeVisible();

    const recovery = await page
      .getByRole("main")
      .getByRole("listitem")
      .filter({ hasText: /^[a-z0-9]{4}-[a-z0-9]{4}$/ })
      .allTextContents();

    expect(recovery).toHaveLength(10);

    // Signing in now takes the password and then a code.
    const phone = await device();

    await signIn(phone, account.email, account.password);
    await expect(phone).toHaveURL("/signin/verify");
    await phone.getByLabel("Code").fill("123456");
    await phone.getByRole("button", { name: "Verify" }).click();
    await expect(
      phone.getByText("That code didn't work. Try the newest one from your app."),
    ).toBeVisible();

    await phone.getByLabel("Code").fill(totp(secret, 0));
    await phone.getByRole("button", { name: "Verify" }).click();
    await expect(phone).toHaveURL("/");

    // A recovery code stands in for the app, once.
    const lostPhone = await device();

    await signIn(lostPhone, account.email, account.password);
    await lostPhone.getByLabel("Code").fill(recovery[0]);
    await lostPhone.getByRole("button", { name: "Verify" }).click();
    await expect(lostPhone).toHaveURL("/");

    const again = await device();

    await signIn(again, account.email, account.password);
    await again.getByLabel("Code").fill(recovery[0]);
    await again.getByRole("button", { name: "Verify" }).click();
    await expect(
      again.getByText("That code didn't work. Try the newest one from your app."),
    ).toBeVisible();

    await page.reload();
    await expect(page.getByText("9 recovery codes left.")).toBeVisible();

    await page.getByLabel("Code from your authenticator app").fill(totp(secret, 1));
    await page.getByRole("button", { name: "Turn off" }).click();
    await expect(page.getByRole("button", { name: "Set up two-factor sign-in" })).toBeVisible();

    // And the password alone is enough again.
    const after = await device();

    await signIn(after, account.email, account.password);
    await expect(after).toHaveURL("/");
  });

  test("cannot be skipped by going straight to the second step", async ({ page }) => {
    await page.goto("/signin/verify");
    await expect(page).toHaveURL("/signin");
  });
});
