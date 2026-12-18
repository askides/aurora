# Load testing

Scripts to fill a database with millions of realistic events, time the dashboard
queries on it, and put the HTTP endpoints under load. Use a database you can
throw away: the seed writes about 20 million rows.

## 1. Seed

```sh
pnpm db:migrate
pnpm loadtest:seed
```

This writes a year of traffic for one large public site (up to 20,000 sessions
and 55,000 events a day, 15.6 million events in all) and 30 small private sites
(about 160,000 events each), about 20 million rows and 14 GB in all. Sign in as
`loadtest@example.com` / `loadtest`. It took 35 minutes on 4 cores. Every row
is generated inside Postgres, and the same flags compute the same data on every
run.

| Flag              | Default | What it sets                                    |
| ----------------- | ------- | ----------------------------------------------- |
| `--sessions`      | 20000   | Sessions a day on the large site at its peak    |
| `--days`          | 365     | Days of history                                 |
| `--sites`         | 30      | Small sites                                     |
| `--site-sessions` | 200     | Sessions a day on each small site at its peak   |
| `--reset`         |         | Delete the previous load-test user and its data |

The rows follow what ingest writes: daily visitor ids, sessions of one or more
pageviews with the opening one flagged, bounces on one-page sessions,
acquisition only on the opening pageview, a long tail of paths and referrers,
and custom events with revenue.

Then build the daily totals the dashboard reads long ranges from, which takes
about 7 minutes on this data (the dashboard would otherwise start it in the
background on its first view):

```sh
pnpm db:rollup
```

Seeding is write-heavy. On a stock Postgres container, raise `max_wal_size`
(for example to `8GB`) first, or checkpoints every few seconds will halve the
speed.

## 2. Time the dashboard queries

```sh
pnpm loadtest:queries
pnpm loadtest:queries --runs 10 --site <website id>
```

For the 24 hour, 7, 30, 90 and 365 day windows (`--windows` picks some), this
times each of the 17 queries a dashboard render runs, then the whole render as
the loader runs it. `--raw` times the queries without the daily totals, as
before they existed; the long windows then take minutes on the default seed.

## 3. Load the HTTP endpoints

Build and start the server in one shell. `AURORA_IP_HEADER` tells the server to
trust the address the load generator sends, so each simulated visitor has its
own rate-limit bucket:

```sh
pnpm build
AURORA_IP_HEADER=x-forwarded-for pnpm start
```

Then, in another shell:

```sh
pnpm loadtest:http --scenario ingest       # tracker beacons only
pnpm loadtest:http --scenario dashboard    # the public dashboard only
pnpm loadtest:http --scenario mixed        # both at once
```

| Flag                      | Default                 | What it sets                         |
| ------------------------- | ----------------------- | ------------------------------------ |
| `--url`                   | `http://localhost:3000` | The server                           |
| `--duration`              | 30                      | Seconds to run                       |
| `--concurrency`           | 50                      | Workers sending tracker beacons      |
| `--dashboard-concurrency` | 5                       | Workers loading the public dashboard |
| `--range`                 | `LAST_7_DAYS`           | The dashboard range preset           |
| `--visitors`              | 20000                   | Distinct simulated visitors          |
| `--site`                  | largest public site     | The website                          |

Each worker sends its next request as soon as the last one is answered. The
report gives requests per second, latency percentiles and the count of each
status code.

## 4. Check the data

```sh
pnpm loadtest:check --minutes 10
```

Checks that the rows written in the last minutes are still consistent: one
opening pageview per session, bounces only on one-page sessions, no gap of 30
minutes inside a session, custom events without visit flags, unique view
tokens. Concurrent pageviews from one visitor are what break sessionization, so
run it after every ingest load test. It exits non-zero when a check fails.
