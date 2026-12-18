/**
 * The whole collection path with nothing stood in for: the built tracker on a
 * real page, its beacons, the ingest routes, Postgres, and the dashboard that
 * reads it all back.
 */
import { cells, panel, row, stat } from "./support/dashboard";
import { SITE_URL } from "./support/env";
import { dashboardUrl, expect, test } from "./support/fixtures";

test.describe("tracking", () => {
  test("counts pageviews, visitors and sessions", async ({ page, site, visitor }) => {
    const first = await visitor();

    await first.visit("/");
    await first.expectBeacon(() => {
      return first.page.getByRole("link", { name: "Pricing" }).click();
    }, "pageview");
    // A client-side route change counts like a page load.
    await first.expectBeacon(() => {
      return first.page.getByRole("button", { name: "Open the docs" }).click();
    }, "pageview");

    const second = await visitor();

    await second.visit("/");

    await page.goto(dashboardUrl(site));

    await expect(stat(page, "Pageviews")).toHaveText("4");
    await expect(stat(page, "Daily Visitors")).toHaveText("2");
    await expect(stat(page, "Sessions")).toHaveText("2");

    const top = panel(page, "Pages: Top");

    await expect(cells(top, "/")).toHaveText(["2", "2"]);
    await expect(cells(top, "/pricing")).toHaveText(["1", "1"]);
    await expect(cells(top, "/docs/intro")).toHaveText(["1", "1"]);

    await page.getByRole("tab", { name: "Entry" }).click();
    await expect(cells(panel(page, "Pages: Entry"), "/")).toHaveText(["2", "2"]);
    await expect(row(panel(page, "Pages: Entry"), "/pricing")).toHaveCount(0);

    await page.getByRole("tab", { name: "Exit" }).click();
    await expect(cells(panel(page, "Pages: Exit"), "/docs/intro")).toHaveText(["1", "1"]);
    await expect(cells(panel(page, "Pages: Exit"), "/")).toHaveText(["1", "1"]);

    // The websites list sums up the same traffic.
    await page.goto("/");

    const listed = page.getByRole("row", { name: new RegExp(site.name) });

    await expect(listed).not.toContainText("Waiting for data");
    await expect(listed.getByRole("cell").nth(2)).toHaveText("4");
    await expect(listed.getByRole("cell").nth(3)).toHaveText("2");
  });

  test("recognises a returning visitor without storing anything in their browser", async ({
    page,
    site,
    visitor,
  }) => {
    const morning = await visitor();

    await morning.visit("/");

    // Nothing on the device: no cookie, no localStorage, no sessionStorage.
    expect(await morning.context.cookies()).toEqual([]);
    expect(
      await morning.page.evaluate(() => {
        return localStorage.length + sessionStorage.length;
      }),
    ).toBe(0);

    await morning.leave();

    // The same person in a brand-new browser profile: same address, same
    // browser, nothing carried over.
    const later = await visitor({ ip: morning.ip });

    await later.visit("/pricing");

    await page.goto(dashboardUrl(site));
    await expect(stat(page, "Pageviews")).toHaveText("2");
    await expect(stat(page, "Daily Visitors")).toHaveText("1");
  });

  test("attributes visits to their source and campaign", async ({ page, site, visitor }) => {
    await (await visitor()).visit("/", { referer: "https://www.google.com/" });
    await (await visitor()).visit("/", { referer: "https://news.ycombinator.com/item?id=1" });
    await (await visitor()).visit("/");
    await (
      await visitor()
    ).visit("/?utm_source=newsletter&utm_medium=email&utm_campaign=launch&utm_term=analytics");

    await page.goto(dashboardUrl(site));

    const channels = panel(page, "Sources: Channel");

    for (const channel of ["Search", "Social", "Direct", "Campaign"]) {
      await expect(cells(channels, channel)).toHaveText(["1", "1"]);
    }

    await page.getByRole("tab", { name: "Referrer" }).click();

    const referrers = panel(page, "Sources: Referrer");

    await expect(row(referrers, /google\.com/)).toHaveCount(1);
    await expect(row(referrers, /news\.ycombinator\.com/)).toHaveCount(1);

    await expect(cells(panel(page, "Campaigns: Source"), "newsletter")).toHaveText(["1", "1"]);

    for (const [tab, value] of [
      ["Medium", "email"],
      ["Campaign", "launch"],
      ["Term", "analytics"],
    ]) {
      await page.getByRole("tab", { name: tab, exact: true }).click();
      await expect(cells(panel(page, `Campaigns: ${tab}`), value)).toHaveText(["1", "1"]);
    }
  });

  test("breaks visits down by device, system, country and language", async ({
    page,
    site,
    visitor,
  }) => {
    const desktop = await visitor({ country: "DE", locale: "de-DE" });

    await desktop.visit("/");
    await desktop.visit("/pricing");

    await (await visitor({ device: "iPhone 13", country: "FR", locale: "fr-FR" })).visit("/");

    await page.goto(dashboardUrl(site));

    const devices = panel(page, "Devices: Device");

    await expect(cells(devices, "desktop")).toHaveText(["2", "1"]);
    await expect(cells(devices, "mobile")).toHaveText(["1", "1"]);

    await page.getByRole("tab", { name: "OS" }).click();
    await expect(cells(panel(page, "Devices: OS"), "Windows")).toHaveText(["2", "1"]);
    await expect(cells(panel(page, "Devices: OS"), "iOS")).toHaveText(["1", "1"]);

    await page.getByRole("tab", { name: "Browser" }).click();
    await expect(panel(page, "Devices: Browser").getByRole("rowheader")).not.toHaveCount(0);

    const countries = panel(page, "Countries: Country");

    await expect(cells(countries, "Germany")).toHaveText(["2", "1"]);
    await expect(cells(countries, "France")).toHaveText(["1", "1"]);

    const languages = panel(page, "Languages: Language");

    await expect(cells(languages, "German (Germany)")).toHaveText(["2", "1"]);
    await expect(cells(languages, "French (France)")).toHaveText(["1", "1"]);
  });

  test("reports custom events as goals, with their revenue and properties", async ({
    page,
    site,
    visitor,
  }) => {
    const buyer = await visitor();

    await buyer.visit("/pricing");
    await buyer.expectBeacon(() => {
      return buyer.page.getByRole("button", { name: "Buy" }).click();
    }, "event");
    await buyer.expectBeacon(() => {
      return buyer.page.getByRole("button", { name: "Sign up" }).click();
    }, "event");

    const another = await visitor();

    await another.visit("/");
    await another.expectBeacon(() => {
      return another.page.getByRole("button", { name: "Sign up" }).click();
    }, "event");

    await page.goto(dashboardUrl(site));

    // Events are goals, not pageviews.
    await expect(stat(page, "Pageviews")).toHaveText("2");

    const goals = panel(page, "Goals");

    await expect(cells(goals, "signup")).toHaveText(["2", "2"]);
    await expect(row(goals, /^purchase/)).toContainText("€49.00");
    await expect(cells(goals, /^purchase/)).toHaveText(["1", "1"]);

    await expect(cells(panel(page, "Properties: plan"), "pro")).toHaveText(["1", "1"]);
  });

  test("reports outbound links, downloads, forms and 404s only when switched on", async ({
    page,
    site,
    visitor,
  }) => {
    // Without the attributes, a click on an outbound link reports nothing.
    const plain = await visitor();

    await plain.visit("/");
    await plain.page.getByRole("link", { name: "Partner" }).click();
    await expect(plain.page.getByRole("heading", { name: "Partner" })).toBeVisible();

    const tracked = await visitor({ tracker: "aurora-outbound aurora-downloads aurora-forms" });

    await tracked.visit("/");
    await tracked.expectBeacon(() => {
      return tracked.page.getByRole("link", { name: "Partner" }).click();
    }, "event");

    await tracked.visit("/");
    await tracked.expectBeacon(() => {
      return tracked.page.getByRole("link", { name: "Brochure" }).click();
    }, "event");

    await tracked.visit("/");
    await tracked.page.getByRole("textbox", { name: "Email" }).fill("someone@example.com");
    await tracked.expectBeacon(() => {
      return tracked.page.getByRole("button", { name: "Subscribe" }).click();
    }, "event");

    const lost = await visitor({ tracker: "aurora-404" });

    await lost.expectBeacon(() => {
      return lost.page.goto(`${SITE_URL}/no-such-page`);
    }, "event");

    await page.goto(dashboardUrl(site));

    const goals = panel(page, "Goals");

    await expect(cells(goals, "Outbound link")).toHaveText(["1", "1"]);
    await expect(cells(goals, "File download")).toHaveText(["1", "1"]);
    await expect(cells(goals, "Form submit")).toHaveText(["1", "1"]);
    await expect(cells(goals, "404")).toHaveText(["1", "1"]);

    // The outbound URL is kept without its query string.
    await page.getByRole("tab", { name: "url" }).click();
    await expect(row(panel(page, "Properties: url"), "https://partner.example/offer")).toHaveCount(
      1,
    );
  });

  test("measures time on page, scroll depth and bounces", async ({ page, site, visitor }) => {
    const reader = await visitor();

    await reader.visit("/blog/hello-world");
    await reader.page.getByText("End of page").scrollIntoViewIfNeeded();
    await reader.page.waitForTimeout(2_000);
    // Leaving sends how long the page was on screen and how far it was read.
    await reader.leave();

    // The last beacon is sent as the page unloads, so it may land a moment later.
    await expect
      .poll(async () => {
        await page.goto(dashboardUrl(site));

        return stat(page, "Avg. visit").textContent();
      })
      .toMatch(/^[1-9]\d*s$/);
    await expect(stat(page, "Bounce rate")).toHaveText("100%");
    await expect(stat(page, "Scroll depth")).toHaveText("100%");

    // A visit that goes on to a second page is not a bounce.
    const explorer = await visitor();

    await explorer.visit("/");
    await explorer.expectBeacon(() => {
      return explorer.page.getByRole("link", { name: "Pricing" }).click();
    }, "pageview");

    await page.reload();
    await expect(stat(page, "Bounce rate")).toHaveText("50%");
  });

  test("leaves out excluded addresses and pages, crawlers, and people who opted out", async ({
    page,
    site,
    visitor,
  }) => {
    const colleague = await visitor();

    await page.goto(`/websites/${site.id}/edit?section=tracking`);
    await page.getByLabel("IP addresses").fill(`${colleague.ip}\n192.0.2.0/24`);
    await page.getByLabel("Pages").fill("/admin/*");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText("Changes saved")).toBeVisible();

    // Accepted, so the address learns nothing, but not counted.
    await colleague.visit("/");
    await (await visitor({ ip: "192.0.2.44" })).visit("/");

    const customer = await visitor();

    await customer.visit("/admin/panel");
    await customer.visit("/pricing");

    const crawler = await visitor({
      userAgent: "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
    });

    await crawler.visit("/");

    // `localStorage.aurora_ignore`, set by the site owner in their own browser.
    const owner = await visitor();

    await owner.context.addInitScript(() => {
      localStorage.setItem("aurora_ignore", "true");
    });

    const beacons: string[] = [];

    owner.page.on("request", (request) => {
      if (request.url().endsWith("/collect")) {
        beacons.push(request.url());
      }
    });
    await owner.page.goto(`${SITE_URL}/`);
    await owner.page.waitForLoadState("networkidle");
    expect(beacons).toEqual([]);

    await page.goto(dashboardUrl(site));
    await expect(stat(page, "Pageviews")).toHaveText("1");
    await expect(cells(panel(page, "Pages: Top"), "/pricing")).toHaveText(["1", "1"]);
    await expect(row(panel(page, "Pages: Top"), "/admin/panel")).toHaveCount(0);
  });

  test("refuses beacons from pages on another site's address", async ({ page, site, visitor }) => {
    await page.goto(`/websites/${site.id}/edit`);
    await page.getByLabel("Website URL").fill("someone-else.example");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByText("Changes saved")).toBeVisible();

    const stranger = await visitor();

    const [response] = await Promise.all([
      stranger.page.waitForResponse((candidate) => {
        return candidate.url().endsWith("/collect");
      }),
      stranger.page.goto(`${SITE_URL}/`),
    ]);

    expect(response.status()).toBe(403);

    await page.goto(dashboardUrl(site));
    await expect(stat(page, "Pageviews")).toHaveText("0");
  });
});
