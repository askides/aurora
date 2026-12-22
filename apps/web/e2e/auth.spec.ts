import { APP_URL, IP_HEADER } from "./support/env";
import { expect, newAccount, nextIp, test } from "./support/fixtures";

test.describe("signing up", () => {
  test("creates an account and lands on an empty websites page", async ({ page }) => {
    const account = newAccount();

    await page.goto("/signup");
    await page.getByLabel("First name").fill(account.firstname);
    await page.getByLabel("Last name").fill(account.lastname);
    await page.getByLabel("Email").fill(account.email);
    await page.getByLabel("Password", { exact: true }).fill(account.password);
    await page.getByLabel("Repeat password").fill(account.password);
    await page.getByRole("button", { name: "Create account" }).click();

    await expect(page).toHaveURL("/");
    await expect(page.getByRole("heading", { name: "Websites", level: 1 })).toBeVisible();
    await expect(page.getByRole("main").getByText("No websites yet")).toBeVisible();
    await expect(page.getByRole("button", { name: "Account menu" })).toContainText(account.email);
  });

  test("refuses passwords that do not match", async ({ page }) => {
    const account = newAccount();

    await page.goto("/signup");
    await page.getByLabel("First name").fill(account.firstname);
    await page.getByLabel("Last name").fill(account.lastname);
    await page.getByLabel("Email").fill(account.email);
    await page.getByLabel("Password", { exact: true }).fill(account.password);
    await page.getByLabel("Repeat password").fill(`${account.password}-typo`);
    await page.getByRole("button", { name: "Create account" }).click();

    await expect(page.getByText("Passwords do not match.")).toBeVisible();
    await expect(page).toHaveURL(/\/signup/);
  });

  test("refuses a short password", async ({ page }) => {
    const account = newAccount();

    await page.goto("/signup");
    await page.getByLabel("First name").fill(account.firstname);
    await page.getByLabel("Last name").fill(account.lastname);
    await page.getByLabel("Email").fill(account.email);
    await page.getByLabel("Password", { exact: true }).fill("short");
    await page.getByLabel("Repeat password").fill("short");
    await page.getByRole("button", { name: "Create account" }).click();

    await expect(page.getByText("Password must be at least 8 characters")).toBeVisible();
  });

  test("refuses an email that already has an account, in any capitalisation", async ({
    page,
    otherUser,
  }) => {
    const { account: existing } = await otherUser();

    await page.goto("/signup");
    await page.getByLabel("First name").fill("Someone");
    await page.getByLabel("Last name").fill("Else");
    await page.getByLabel("Email").fill(existing.email.toUpperCase());
    await page.getByLabel("Password", { exact: true }).fill("another-password");
    await page.getByLabel("Repeat password").fill("another-password");
    await page.getByRole("button", { name: "Create account" }).click();

    await expect(page.getByText("An account with that email already exists.")).toBeVisible();
  });
});

test.describe("signing in", () => {
  test("signs in with the email in any capitalisation and signs out", async ({
    page,
    otherUser,
  }) => {
    const { account } = await otherUser();

    await page.goto("/signin");
    await page.getByLabel("Email").fill(account.email.toUpperCase());
    await page.getByLabel("Password").fill(account.password);
    await page.getByRole("button", { name: "Sign in" }).click();

    await expect(page).toHaveURL("/");
    await expect(page.getByRole("button", { name: "Account menu" })).toContainText(account.email);

    await page.getByRole("button", { name: "Account menu" }).click();
    await page.getByRole("menuitem", { name: /sign out/i }).click();

    await expect(page).toHaveURL(/\/signin/);

    // The session is gone, not only the page.
    await page.goto("/account");
    await expect(page).toHaveURL(/\/signin/);
  });

  test("gives one message for a wrong password and an unknown email", async ({
    page,
    otherUser,
  }) => {
    const { account } = await otherUser();

    await page.goto("/signin");
    await page.getByLabel("Email").fill(account.email);
    await page.getByLabel("Password").fill("not-the-password");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByText("Invalid email or password.")).toBeVisible();

    await page.getByLabel("Email").fill("nobody-here@example.com");
    await page.getByLabel("Password").fill("not-the-password");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByText("Invalid email or password.")).toBeVisible();
    await expect(page).toHaveURL(/\/signin/);
  });

  test("sends a signed-out visitor to sign in, then back where they were going", async ({
    page,
    otherUser,
  }) => {
    const { account } = await otherUser();

    await page.goto("/account");
    await expect(page).toHaveURL(/\/signin\?redirectTo=%2Faccount/);

    await page.getByLabel("Email").fill(account.email);
    await page.getByLabel("Password").fill(account.password);
    await page.getByRole("button", { name: "Sign in" }).click();

    await expect(page).toHaveURL("/account");
    await expect(page.getByRole("heading", { name: "Account", level: 1 })).toBeVisible();
  });

  test("never redirects to another site after signing in", async ({ page, otherUser }) => {
    const { account } = await otherUser();

    await page.goto("/signin?redirectTo=https://evil.example/");
    await page.getByLabel("Email").fill(account.email);
    await page.getByLabel("Password").fill(account.password);
    await page.getByRole("button", { name: "Sign in" }).click();

    await expect(page).toHaveURL("/");
  });

  test("sends a signed-in visitor away from the sign-in and sign-up pages", async ({
    page,
    account,
  }) => {
    expect(account.email).toBeTruthy();

    await page.goto("/signin");
    await expect(page).toHaveURL("/");

    await page.goto("/signup");
    await expect(page).toHaveURL("/");
  });

  test("slows down repeated attempts from one address", async ({ page }) => {
    await page.goto("/signin");

    // Ten at once are allowed, then the limit answers instead of the password check.
    for (let attempt = 0; attempt < 11; attempt += 1) {
      await page.getByLabel("Email").fill("nobody-here@example.com");
      await page.getByLabel("Password").fill("guess");
      await page.getByRole("button", { name: "Sign in" }).click();
      await expect(page.getByRole("button", { name: "Sign in" })).toBeEnabled();
    }

    await expect(page.getByText("Too many attempts. Wait a minute and try again.")).toBeVisible();
  });
});

function signupFields(account: ReturnType<typeof newAccount>) {
  return {
    firstname: account.firstname,
    lastname: account.lastname,
    email: account.email,
    password: account.password,
    confirmPassword: account.password,
  };
}

/**
 * What every install behind an HTTPS proxy looks like from inside: the browser
 * says the page is on https, the proxy speaks plain http to Aurora and says so
 * in X-Forwarded-Proto. React Router refuses a form post whose Origin is not
 * the address the request arrived on, so unless the server believes the proxy,
 * nobody behind one can sign up or sign in.
 */
test.describe("behind a proxy that terminates https", () => {
  test("accepts a form posted from the https address", async ({ request }) => {
    const response = await request.post("/signup", {
      form: signupFields(newAccount()),
      maxRedirects: 0,
      headers: {
        Origin: APP_URL.replace("http://", "https://"),
        "X-Forwarded-Proto": "https",
        [IP_HEADER]: nextIp(),
      },
    });

    expect(response.status()).toBe(302);
    expect(response.headers().location).toBe("/");
  });

  test("still refuses a form posted from another site", async ({ request }) => {
    const response = await request.post("/signup", {
      form: signupFields(newAccount()),
      maxRedirects: 0,
      headers: {
        Origin: "https://elsewhere.example",
        "X-Forwarded-Proto": "https",
        [IP_HEADER]: nextIp(),
      },
    });

    expect(response.status()).toBe(400);
  });
});
