# Browser tests

End-to-end tests that use Aurora the way people do: in Chromium, against the
production build, a real Postgres and the real tracker. They sit beside the
Vitest suites in `app/`, which test each half of the app on its own; these
check that the halves work together.

## Running them

You need Postgres (`docker compose up -d --wait` from the repository root) and
a production build:

```bash
pnpm build
pnpm test:e2e
```

The first time, install the browser with `pnpm exec playwright install chromium`.

Useful variations:

```bash
pnpm test:e2e e2e/tracking.spec.ts          # one file
pnpm test:e2e -g "two-factor"               # tests whose name matches
pnpm test:e2e --ui                          # watch and step through them
pnpm test:e2e --headed --workers=1          # see the browser
pnpm exec playwright show-report            # the report of the last run
```

Rebuild after changing the app or the tracker: the suite runs whatever is in
`build/`.

## What it sets up

Playwright starts two servers before the tests and stops them afterwards:

- **Aurora**, on port 4173, from `support/start-app.ts`. It drops and creates a
  database called `aurora_e2e` on the server in `DATABASE_URL` (or
  `AURORA_TEST_DATABASE_URL`), runs the migrations, and starts the build with
  `NODE_ENV=production`. The database in `DATABASE_URL` is never written to.
  `aurora_e2e` is kept after the run so you can look at it, and replaced by
  the next one.
- **A customer's website**, on port 4174, from `support/site-server.ts`. Every
  page loads `tracker.js` from Aurora, the way a real site does after pasting
  the snippet. It is reached as `site.localhost`, which Chromium resolves to
  this machine.

Set `E2E_APP_PORT` or `E2E_SITE_PORT` if those ports are taken.

## How the tests are isolated

Every test signs up its own account and adds its own site, so tests share
nothing and run in parallel.

Aurora tells clients apart by their address. The suite starts it with
`AURORA_IP_HEADER` and `AURORA_COUNTRY_HEADER` set to headers that each
browser sends, and gives every browser an address of its own. That is how one
test brings in three visitors from three countries, and why no test runs into
another's sign-in or ingest rate limit.

## Writing a test

Import `test` and `expect` from `support/fixtures.ts`. Its fixtures:

- `account`: a new account the test's `page` is signed in to.
- `site`: a site that account owns, registered under `site.localhost`.
- `visitor(options)`: a separate browser on the site, with its own address,
  and optionally a country, language, device or crawler user agent, or extra
  attributes for the tracker's script tag (`tracker: "aurora-outbound"`).
  `visitor.visit(path)` opens a page and waits until Aurora accepted its
  pageview; `visitor.expectBeacon(action)` does the same for a click or
  anything else that should send an event.
- `device()`: a fresh browser with its own address, for the same person on a
  second device.
- `otherUser()`: another person, signed up in a browser of their own.

`support/dashboard.ts` reads the dashboard: `stat(page, "Pageviews")` for a
figure above the chart, and `cells(panel(page, "Pages: Top"), "/pricing")` for
the counts in a row of a breakdown.

Find elements by role and accessible name, as a screen reader would, rather
than by CSS class. When a test needs data from the past, import it as CSV (see
`imports.spec.ts`), since the tracker can only record the present.
