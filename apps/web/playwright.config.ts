import { defineConfig, devices } from "@playwright/test";
import { APP_URL, SITE_PORT } from "./e2e/support/env";

/**
 * The browser suite: the production build, a real Postgres and the real
 * tracker, driven through Chromium the way people use Aurora. See e2e/README.md.
 */
export default defineConfig({
  testDir: "e2e",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  // One retry in CI, so a flake shows up as "flaky" in the report rather than
  // failing the build, and is still visible to fix.
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : undefined,
  reporter: process.env.CI ? [["github"], ["html", { open: "never" }]] : [["list"]],
  timeout: 30_000,
  expect: { timeout: 10_000 },
  use: {
    ...devices["Desktop Chrome"],
    baseURL: APP_URL,
    locale: "en-US",
    timezoneId: "UTC",
    trace: "retain-on-failure",
  },
  webServer: [
    {
      command: "tsx e2e/support/start-app.ts",
      url: `${APP_URL}/signin`,
      reuseExistingServer: false,
      timeout: 60_000,
      stdout: "ignore",
      stderr: "pipe",
    },
    {
      command: "tsx e2e/support/site-server.ts",
      url: `http://127.0.0.1:${SITE_PORT}/`,
      reuseExistingServer: false,
    },
  ],
});
