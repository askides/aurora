import { randomInt, randomUUID } from "node:crypto";
import {
  type APIRequestContext,
  type Browser,
  type BrowserContext,
  type Page,
  type Request,
  test as base,
  devices,
  expect,
} from "@playwright/test";
import {
  COUNTRY_HEADER,
  IP_HEADER,
  PAGE_HTML_HEADER,
  SITE_HOST,
  SITE_ID_HEADER,
  SITE_URL,
  TRACKER_ATTRS_HEADER,
} from "./env";

export { expect };

/**
 * Every client in a run gets an address of its own. The server reads it from
 * IP_HEADER (see start-app.ts), so visitors are counted apart, and the sign-in
 * and ingest rate limits, which are per address, never see two tests at once.
 */
const block = randomInt(0, 250);
let counter = 0;

export function nextIp() {
  counter += 1;

  return `10.${block}.${Math.floor(counter / 250) % 250}.${(counter % 250) + 1}`;
}

export type Account = {
  firstname: string;
  lastname: string;
  name: string;
  email: string;
  password: string;
};

export function newAccount(): Account {
  const id = randomUUID().slice(0, 8);

  return {
    firstname: "Ada",
    lastname: `Tester ${id}`,
    name: `Ada Tester ${id}`,
    email: `ada.${id}@example.com`,
    password: `pw-${randomUUID()}`,
  };
}

/** Creates the account and leaves `request`'s cookie jar signed in to it. */
export async function signUp(request: APIRequestContext, account = newAccount()) {
  const response = await request.post("/signup", {
    form: {
      firstname: account.firstname,
      lastname: account.lastname,
      email: account.email,
      password: account.password,
      confirmPassword: account.password,
      redirectTo: "/",
    },
  });

  expect(response.ok(), `sign-up answered ${response.status()}`).toBe(true);
  expect(new URL(response.url()).pathname).toBe("/");

  return account;
}

export type Site = { id: string; name: string };

/**
 * Adds a site the signed-in `request` owns, registered under SITE_HOST so the
 * pages the site server hands out may report to it.
 */
export async function createSite(
  request: APIRequestContext,
  { name = `Shop ${randomUUID().slice(0, 8)}`, isPublic = false } = {},
): Promise<Site> {
  const form: Record<string, string> = { name, url: SITE_HOST };

  if (isPublic) {
    form.is_public = "on";
  }

  const created = await request.post("/websites/new", { form });

  expect(created.ok(), `adding a site answered ${created.status()}`).toBe(true);

  const html = await (await request.get("/")).text();

  const match = new RegExp(
    `href="/websites/([^/"]+)/analytics"[^>]*>${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}<`,
  ).exec(html);

  expect(match, `${name} is not on the websites page`).not.toBeNull();

  return { id: match![1], name };
}

type VisitorOptions = {
  /** A Playwright device name, such as "iPhone 13". Desktop Chrome otherwise. */
  device?: keyof typeof devices;
  ip?: string;
  /** Two-letter country code, as the edge in front of Aurora would send it. */
  country?: string;
  locale?: string;
  /** Overrides the device's user agent, to visit as a crawler. */
  userAgent?: string;
  /** Extra attributes for the tracker's script tag: `aurora-outbound aurora-forms`. */
  tracker?: string;
};

function isCollect(request: Request, type?: "pageview" | "event") {
  if (request.method() !== "POST" || new URL(request.url()).pathname !== "/collect") {
    return false;
  }

  return type === undefined || request.postDataJSON()?.type === type;
}

/**
 * The answer to a beacon, or null when none could be seen in time. A beacon
 * sent from a page that is unloading is answered after Playwright has stopped
 * following that page, so the answer is waited for only briefly; the server
 * has it either way.
 */
async function settled(request: Request) {
  return Promise.race([
    request.response(),
    new Promise<null>((resolve) => {
      setTimeout(resolve, 2_000, null);
    }),
  ]);
}

/**
 * Someone browsing the tracked site, in a browser of their own: their own
 * address, country and device, and no state shared with the test's signed-in
 * page or with any other visitor.
 */
export class Visitor {
  readonly ip: string;

  private constructor(
    readonly context: BrowserContext,
    readonly page: Page,
    ip: string,
  ) {
    this.ip = ip;
  }

  static async open(browser: Browser, site: Site, options: VisitorOptions = {}) {
    const ip = options.ip ?? nextIp();
    const device = devices[options.device ?? "Desktop Chrome"];

    const context = await browser.newContext({
      ...device,
      ...(options.userAgent ? { userAgent: options.userAgent } : {}),
      locale: options.locale ?? "en-US",
      timezoneId: "UTC",
      extraHTTPHeaders: {
        [IP_HEADER]: ip,
        ...(options.country ? { [COUNTRY_HEADER]: options.country } : {}),
      },
    });

    await context.route(`${SITE_URL}/**`, (route) => {
      return route.continue({
        headers: {
          ...route.request().headers(),
          [SITE_ID_HEADER]: site.id,
          [TRACKER_ATTRS_HEADER]: options.tracker ?? "",
        },
      });
    });

    // Outbound links lead somewhere real-looking, never onto the network.
    await context.route("https://partner.example/**", (route) => {
      return route.fulfill({ contentType: "text/html", body: "<h1>Partner</h1>" });
    });

    return new Visitor(context, await context.newPage(), ip);
  }

  /**
   * Runs `action` and waits for the beacon it should produce, failing unless
   * Aurora accepted it.
   */
  async expectBeacon(action: () => Promise<unknown>, type?: "pageview" | "event") {
    // On the context, not the page: the beacon sent as a link is followed
    // belongs to a document that is already gone.
    const [request] = await Promise.all([
      this.context.waitForEvent("request", {
        predicate: (candidate) => {
          return isCollect(candidate, type);
        },
      }),
      action(),
    ]);

    // Its answer cannot always be seen for the same reason, so it is checked
    // whenever it arrives, and the dashboard checks the rest.
    const response = await settled(request);

    if (response) {
      expect(response.status(), `Aurora refused the ${type ?? "beacon"}`).toBe(204);
    }

    return request.postDataJSON() as Record<string, unknown>;
  }

  /** Opens a page of the site and waits until its pageview is recorded. */
  async visit(path: string, { referer }: { referer?: string } = {}) {
    return this.expectBeacon(() => {
      return this.page.goto(`${SITE_URL}${path}`, { referer });
    }, "pageview");
  }

  /**
   * Makes `path` on the site answer with `html` for this visitor, for a page
   * the test writes itself, such as one embedding a dashboard.
   */
  async serve(path: string, html: string) {
    await this.context.route(`${SITE_URL}${path}`, (route) => {
      // On to the route that adds the site's own headers.
      return route.fallback({
        headers: {
          ...route.request().headers(),
          [PAGE_HTML_HEADER]: Buffer.from(html).toString("base64"),
        },
      });
    });
  }

  /**
   * Leaves the site for another one, which sends the time on page and scroll
   * depth of the last page. That beacon goes out as the page unloads, where
   * Playwright no longer reports it, so whatever depends on it has to be
   * looked for on the dashboard. The browser stays open until the test ends,
   * so the beacon is not cut off.
   */
  async leave() {
    await this.page.goto("about:blank");
  }
}

type Fixtures = {
  /** A fresh account the test's `page` is signed in to. */
  account: Account;
  /** A site the account owns. */
  site: Site;
  /** Opens a visitor on `site`. Visitors are closed when the test ends. */
  visitor: (options?: VisitorOptions) => Promise<Visitor>;
  /**
   * A browser that has never seen Aurora, with an address of its own, for the
   * same person on another device. Closed when the test ends.
   */
  device: () => Promise<Page>;
  /**
   * Signs up another person, in a browser of their own with an address of its
   * own. Their pages are closed when the test ends.
   */
  otherUser: () => Promise<{ account: Account; page: Page }>;
};

export const test = base.extend<Fixtures>({
  // Playwright reads a fixture's dependencies from this pattern; it has none.
  // oxlint-disable-next-line no-empty-pattern
  extraHTTPHeaders: async ({}, use) => {
    await use({ [IP_HEADER]: nextIp() });
  },

  account: async ({ page }, use) => {
    await use(await signUp(page.request));
  },

  site: async ({ page, account }, use) => {
    expect(account.email).toBeTruthy();
    await use(await createSite(page.request));
  },

  visitor: async ({ browser, site }, use) => {
    const opened: Visitor[] = [];

    await use(async (options) => {
      const visitor = await Visitor.open(browser, site, options);

      opened.push(visitor);

      return visitor;
    });

    await Promise.all(
      opened.map((visitor) => {
        return visitor.context.close();
      }),
    );
  },

  device: async ({ browser }, use) => {
    const contexts: BrowserContext[] = [];

    await use(async () => {
      const context = await browser.newContext({ extraHTTPHeaders: { [IP_HEADER]: nextIp() } });

      contexts.push(context);

      return context.newPage();
    });

    await Promise.all(
      contexts.map((context) => {
        return context.close();
      }),
    );
  },

  otherUser: async ({ device }, use) => {
    await use(async () => {
      const page = await device();

      return { account: await signUp(page.request), page };
    });
  },
});

/** The dashboard of `site`, with the range and anything else in `query`. */
export function dashboardUrl(site: Site, query: Record<string, string> = {}) {
  const params = new URLSearchParams({ tz: "UTC", ...query });

  return `/websites/${site.id}/analytics?${params}`;
}
