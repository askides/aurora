<img src="https://raw.githubusercontent.com/askides/aurora/main/apps/web/public/logo.svg" alt="" height="72" />

# Aurora

Open, cookie-free website analytics you host yourself.

Aurora measures your traffic without storing anything on your visitors' devices
— no cookies, no `localStorage`, no fingerprinting — and keeps every event in a
Postgres database you control. The tracking script is about 3 KB over the wire.

[![Release](https://img.shields.io/github/v/release/askides/aurora?style=flat-square)](https://github.com/askides/aurora/releases)
[![License](https://img.shields.io/badge/license-MIT-blue?style=flat-square)](#license)

![The Aurora dashboard: pageviews, daily visitors, sessions, bounce rate,
average visit and scroll depth over 30 days, above a daily pageviews chart
with two notes pinned to it.](.github/assets/dashboard.jpg)

<table>
  <tr>
    <td width="50%"><img src=".github/assets/breakdowns.jpg" alt="Pages, sources, devices and countries panels"></td>
    <td width="50%"><img src=".github/assets/goals.jpg" alt="Goals with revenue, and a signup funnel"></td>
  </tr>
  <tr>
    <td align="center"><b>Breakdowns</b> · pages, sources, devices, countries</td>
    <td align="center"><b>Goals and funnels</b> · custom events, revenue, steps</td>
  </tr>
  <tr>
    <td width="50%"><img src=".github/assets/filters.jpg" alt="The dashboard filtered by channel and country, in the light theme"></td>
    <td width="50%"><img src=".github/assets/public.jpg" alt="A public, read-only dashboard"></td>
  </tr>
  <tr>
    <td align="center"><b>Filters</b> · click any row to narrow the view</td>
    <td align="center"><b>Public dashboards</b> · share or embed read-only</td>
  </tr>
</table>

The screenshots use the sample data from `pnpm db:seed`.

## Why cookie-free matters

ePrivacy Art. 5(3) governs "storage of information in terminal equipment" — a
`localStorage` key counts just as much as a cookie does. Aurora writes to
neither, so there is no consent banner to show for it.

Visitors are identified by a rotating HMAC derived from the IP address, user
agent and a server-side salt, never by a stored identifier. The hash input
rotates daily, so yesterday's visitor id cannot be linked to today's, and
nothing that leaves the browser can be traced back to a person.

## Quick start

You need a server with Docker and a domain that points at it.

```bash
mkdir aurora && cd aurora
curl -fsSLO https://raw.githubusercontent.com/askides/aurora/main/deploy/compose.yml
curl -fsSL -o .env https://raw.githubusercontent.com/askides/aurora/main/deploy/.env.example
```

Set your domain and three secrets in `.env`, then:

```bash
docker compose up -d
```

That starts Aurora, its Postgres and Caddy, which gets the HTTPS certificate by
itself. Open `https://your-domain/signup`, create an account, and add a site.
To try it on your own machine, use `localhost` as the domain.

[Self-hosting Aurora](docs/self-hosting.md) covers the rest: closing sign-up,
your own proxy or database, upgrades, backups and a lost password.

### Just the image

With a Postgres and an HTTPS proxy of your own. `AURORA_IP_HEADER` names the
header your proxy puts the visitor's address in; the settings are below:

```bash
docker run -d --name aurora -p 3000:3000 \
  -e DATABASE_URL=postgres://user:password@host:5432/aurora \
  -e SESSION_SECRET="$(openssl rand -base64 32)" \
  -e AURORA_SALT="$(openssl rand -base64 32)" \
  -e AURORA_IP_HEADER=x-forwarded-for \
  ghcr.io/askides/aurora:latest
```

Images are published for `linux/amd64` and `linux/arm64`. Use `:latest` or pin a
version (`:4`, `:4.0`, `:4.0.0`); `:edge` tracks `main` and is not stable.

Aurora creates its tables the first time it starts, and brings them up to date
whenever you start a newer version, so upgrading is pulling the new image and
starting it. Take a database backup first.

`GET /health` answers 200 while the server and its database are up and 503
otherwise, for an uptime monitor or an orchestrator. The image's own health
check uses it, so `docker ps` shows the container as healthy or not.

## Configuration

| Variable                | Required          | Description                                                                                    |
| ----------------------- | ----------------- | ---------------------------------------------------------------------------------------------- |
| `DATABASE_URL`          | yes               | Postgres connection string, used at runtime and for migrations.                                |
| `SESSION_SECRET`        | yes               | Signs the session cookie. `openssl rand -base64 32`.                                           |
| `AURORA_SALT`           | yes in production | HMAC salt for visitor ids. Without it they would be derivable by anyone, so boot fails.        |
| `AURORA_IP_HEADER`      | yes in production | The forwarding header your proxy overwrites, e.g. `cf-connecting-ip`, or `none` with no proxy. |
| `AURORA_COUNTRY_HEADER` | no                | The header your edge writes the country code into, when it isn't one of the three known ones.  |
| `AURORA_DISABLE_SIGNUP` | no                | `true` closes sign-up once the first account exists. Invited people can still join.            |

Anyone who can reach your Aurora can create an account on it, and sees only
their own sites. If the instance is yours alone, or your team's, set
`AURORA_DISABLE_SIGNUP=true` after creating your account. `/signup` then turns
strangers away, and the people you invite to a site from its
settings can still create theirs from the invitation link.

`AURORA_IP_HEADER` deserves a word. Every forwarding header is client-supplied
until some hop overwrites it, and which hop that is depends on your topology
rather than on anything the request can prove. Guessing among them would let any
client pick its own address, which makes visitor, session and bounce figures
forgeable, so in production Aurora refuses to start until you name the header:
`cf-connecting-ip` behind Cloudflare, `x-real-ip` or `x-forwarded-for` behind
nginx, Caddy or Traefik. Set it to `none` when nothing is in front of Aurora;
no header is believed then, and visitors are told apart by browser alone.

The same setting tells Aurora whether to believe the proxy about the address
and scheme people used (`X-Forwarded-Host`, `X-Forwarded-Proto`). Behind an
HTTPS proxy it has to, or it refuses every form as coming from another site, so
do not use `none` there. Make sure your proxy passes the original `Host` and
sets `X-Forwarded-Proto`; Caddy and Traefik do by default, and
[the guide](docs/self-hosting.md#using-your-own-proxy) has the nginx lines.

## Adding the tracker to a site

Paste the snippet the dashboard gives you into your page's `<head>`:

```
<script async defer src="https://your-instance/tracker.js" aurora-id="YOUR_SITE_ID"></script>
```

Pageviews, including client-side route changes, are tracked automatically.

For custom events, call the global — it queues calls made before the script has
loaded, so it is safe to use immediately:

```js
aurora("signup");
aurora("purchase", {
  props: { plan: "pro" },
  revenue: { amount: 49.0, currency: "EUR" },
});
```

Props take scalars only, up to 24 keys. Revenue currencies are ISO-4217.

The script can also report some events by itself. Each one is off until you add
its attribute to the script tag, and each lands in Goals like any other event:

| Attribute          | Reports                                                                                    |
| ------------------ | ------------------------------------------------------------------------------------------ |
| `aurora-outbound`  | `Outbound link`: a click on a link to another site, with its URL (query and fragment cut). |
| `aurora-downloads` | `File download`: a click on a link to a file. Add extensions as a value: `="sketch,fig"`.  |
| `aurora-forms`     | `Form submit`: a form being submitted, named by its id, name or action path.               |
| `aurora-404`       | `404`: put it on the tag of your not-found page to count the paths people could not find.  |

## What the dashboard shows

Visits, unique visitors, sessions, bounce rate, average session duration and
scroll depth over
a range you pick, in a timezone you pick, on a Recharts timeseries. Breakdowns
cover pages, referrers, acquisition channels, countries, browsers, operating
systems, devices, languages and the full set of UTM parameters, plus custom
events with their props and revenue.

A range picked on the calendar is written into the address as two days in the
chosen timezone, `?from=2026-03-01&to=2026-03-07`, the last one included, so a
link can be read and edited by hand. `from` and `to` also take epoch
milliseconds for a window that is not whole days.

Click any row in a panel to filter the whole dashboard by it; filters stack,
stay in the URL, and acquisition filters (channel, referrer, UTM) keep every
page of the visits that arrived that way.

The Pages card also lists entry and exit pages: the page each visit started
and ended on. Props passed with custom events get their own Properties card,
one tab per key. The chart can plot pageviews, daily visitors or sessions, and
can overlay the previous period. Export CSV downloads the view on screen, with
its range and filters, as one spreadsheet.

[How Aurora counts](docs/how-aurora-counts.md) explains what each figure means
and where a cookie-free count differs from what you may expect.

Each site's settings can exclude IP addresses or CIDR ranges and page patterns
(`/admin/*`) from being counted. To leave out your own visits in one browser,
run `localStorage.aurora_ignore = "true"` in its console on your site: the
script reads that flag and never writes anything itself.

Funnels are defined in a site's settings as ordered steps, each a page (with
`*` wildcards) or a goal, and the dashboard shows how many visits reached each
step in order. They are counted within a visit, since visitor ids reset daily.

Filters can be saved as named segments and reapplied from the Segments menu,
and notes can be pinned to a day on the chart (a launch, an outage) to explain
what moved the numbers.

History from before Aurora can be imported in a site's settings, from Google
Analytics 4 (with a service account key that is used once and not stored) or
from CSV files of daily totals, pages and sources. Imported days stop the day
before the site's first tracked pageview, and are added to the figures, the
daily chart, top pages and referrers whenever no filter is applied; they are
totals, so they cannot be filtered or split further.

A site can be shared with other people on the same Aurora from its settings.
Members are viewers, who see the dashboard, or admins, who can also change the
settings and the members; only the owner can delete the site or transfer it to
a member. Aurora sends no mail, so an invitation is a link you pass on
yourself: it works once, for seven days, and whoever opens it signs in or
creates an account to accept.

Any site can be shared, which exposes its dashboard read-only at a public link,
`/share/<token>`, without a login. The link does not contain the site id, so it
cannot be worked out from the tracking snippet. Making a new link in the site's
settings, or switching sharing off, stops the old link and every embed made
with it.

Long ranges stay fast on large sites because finished days are kept as daily
totals: a dashboard reads one row per day and only scans raw events for today
and the partial day at the start of the range. A day is added to the totals two
hours after it ends, UTC. The totals are built in the background the first time
someone opens a site's dashboard, so after upgrading an install with a lot of
history the first views read raw events until the job catches up (about 5
minutes for a year of 15 million events). Filtered views always read raw events.

A public dashboard can also be embedded in another site: its settings give an
iframe snippet that drops Aurora's header, follows `theme=light` or
`theme=dark`, can take `background=transparent`, and grows to the dashboard's
height.

Each account can turn on two-factor sign-in on its Account page: a code from
an authenticator app after the password, with ten single-use recovery codes
for a lost phone.

## Stats API

Create a key under Account, then send it as a bearer token:

```sh
curl -H "Authorization: Bearer aur_..." https://aurora.example.com/api/v2/sites
curl -H "Authorization: Bearer aur_..." \
  "https://aurora.example.com/api/v2/sites/<site id>/stats?range=30d&tz=Europe/Rome&country=IT"
```

| Endpoint                                  | Returns                                                      |
| ----------------------------------------- | ------------------------------------------------------------ |
| `/api/v2/sites`                           | Your sites and the ones shared with you.                     |
| `/api/v2/sites/:id/stats`                 | Pageviews, visitors, sessions, bounce rate, time and scroll. |
| `/api/v2/sites/:id/timeseries`            | The chart, one point per hour or day. Takes `metric`.        |
| `/api/v2/sites/:id/breakdowns/:dimension` | One panel, such as `pages`, `referrers` or `countries`.      |
| `/api/v2/sites/:id/goals`                 | Custom events with their revenue and properties.             |
| `/api/v2/sites/:id/funnels`               | Each funnel's steps and how many visits reached them.        |

Every site endpoint takes the dashboard's own query parameters, so the query
string of any dashboard URL works as is, and each computes only its own part.
The dimensions are `pages`, `entry-pages`, `exit-pages`, `referrers`,
`channels`, `browsers`, `os`, `devices`, `countries`, `locales` and
`utm-sources`, `utm-mediums`, `utm-campaigns`, `utm-terms`, `utm-contents`.
Times are ISO 8601, durations are milliseconds, and rates are between 0 and 1.
A key reads every site its owner can open, is shown once when it is created,
and is stored only as a hash.
Errors are JSON too: `{"error": "..."}` with a 400, 401 or 404.

## MCP server

AI assistants that speak the Model Context Protocol (Claude, ChatGPT, Cursor
and others) can read your analytics from `https://aurora.example.com/api/mcp`
over Streamable HTTP, with an API key from the Account page as the bearer
token. It offers three read-only tools: `list_sites`, `get_stats` (the
dashboard's figures and top breakdowns for a window, with filters) and
`get_timeseries`. For a client configured with JSON:

```json
{
  "mcpServers": {
    "aurora": {
      "type": "http",
      "url": "https://aurora.example.com/api/mcp",
      "headers": { "Authorization": "Bearer aur_..." }
    }
  }
}
```

## Development

Requires Node 22 and pnpm 10.

```bash
git clone https://github.com/askides/aurora
cd aurora
pnpm install

docker compose up -d --wait postgres      # dev Postgres on host port 5434
cp apps/web/.env.example apps/web/.env
pnpm db:migrate
pnpm dev
```

The compose Postgres is pinned to a patch release on purpose. Aurora resolves a
window's boundaries in JS and groups the buckets inside it in SQL, so Node's
tzdata and Postgres's have to agree about a zone or the two halves of a chart
disagree by that zone's offset, silently. Both sides assert their own copy
against `AURORA_TZDATA`; move them together or neither.

### Scripts

| Command           | Description                                           |
| ----------------- | ----------------------------------------------------- |
| `pnpm dev`        | Run the dashboard in development                      |
| `pnpm build`      | Build every workspace package                         |
| `pnpm test`       | Run the test suites                                   |
| `pnpm test:e2e`   | Run the browser tests ([how](apps/web/e2e/README.md)) |
| `pnpm typecheck`  | Typecheck every workspace package                     |
| `pnpm lint`       | oxlint                                                |
| `pnpm format`     | oxfmt                                                 |
| `pnpm start`      | Apply migrations, then serve the production build     |
| `pnpm db:migrate` | Apply migrations                                      |
| `pnpm db:seed`    | Seed sample data                                      |
| `pnpm db:rollup`  | Build every site's daily totals now                   |
| `pnpm db:studio`  | Open Drizzle Studio                                   |

### Layout

pnpm workspace, one deployable app plus the script it serves:

```
apps/
  web       React Router app — dashboard, /collect endpoints, tracker host
packages/
  tracker   Browser tracking script, bundled to apps/web/public/tracker.js
```

`apps/web/app` is organised by feature:

```
routes/       Thin route files: read the request, call a feature, render
  app/        Signed-in pages
  public/     Shared dashboard, CSV export, invites
  auth/       Sign in, sign up, sign out
  api/        /api/v2 and /api/mcp
  ingest/     /collect and /collect/duration
features/     analytics, api-keys, auth, funnels, imports, ingest, mcp, sites
  <name>/
    server/   Queries and actions. Server only, every file ends in .server.ts
    ui/       React components
    shared/   Code both sides use. No Node modules, no server imports
platform/     Server plumbing under every feature: database, rate limit, client address
ui/           Design system: primitives, components, hooks, formatting
shell/        App chrome
```

oxlint enforces the boundaries. `ui/` and `shared/` folders cannot import server
code, `platform/` and `ui/` cannot import a feature, and a feature imports only
the features before it in this order: auth, sites, ingest, funnels, imports,
analytics, api-keys, mcp.

### Built with

[React Router](https://reactrouter.com/) in framework mode,
[Drizzle](https://orm.drizzle.team/) on PostgreSQL,
[Tailwind CSS](https://tailwindcss.com/) with
[shadcn/ui](https://ui.shadcn.com/), [Recharts](https://recharts.org/),
[Vitest](https://vitest.dev/), [Playwright](https://playwright.dev/), and
[oxlint/oxfmt](https://oxc.rs/).

## Contributing

[CONTRIBUTING.md](CONTRIBUTING.md) has the setup, the checks to run and how to
send a change. Report security problems privately, as [SECURITY.md](SECURITY.md)
describes.

Commits follow [Conventional Commits](https://www.conventionalcommits.org/) with
a required scope and an all-lowercase message, enforced by a commit-msg hook and
again in CI:

```
feat(analytics): add the campaign breakdown panel
fix(ingest): reject null props on the collect route
```

Releases are cut by hand.
[semantic-release](https://github.com/semantic-release/semantic-release) runs
when a maintainer starts the Release workflow: it reads every commit merged
since the last tag, bumps the version, writes `CHANGELOG.md`, tags, publishes a
GitHub release and pushes the versioned images to GHCR. Merging to `main` only
updates `:edge`. Don't edit versions or the changelog by hand.

Versioning follows [SemVer](https://semver.org/). Aurora 4 is a ground-up
rewrite with no migration path from 1.x or 2.x; see
[CHANGELOG.md](CHANGELOG.md).

## License

[MIT](LICENSE).
