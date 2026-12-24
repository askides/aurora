# Self-hosting Aurora

How to run Aurora on your own server, keep it up to date and keep its data
safe. The short version is three containers from one compose file: Aurora, its
Postgres database, and Caddy in front for HTTPS.

## What you need

- A server with Docker and the compose plugin. 1 GB of memory is enough to
  start with.
- A domain or subdomain that points at the server, such as
  `analytics.example.com`.
- Ports 80 and 443 open to the internet, so Caddy can get a certificate.

Aurora has to be served over HTTPS. Browsers only keep its sign-in cookie on a
secure connection, and a page on HTTPS can only report to a tracker on HTTPS.
The one exception is `localhost`, for trying it out.

## Install

```bash
mkdir aurora && cd aurora
curl -fsSLO https://raw.githubusercontent.com/askides/aurora/main/deploy/compose.yml
curl -fsSL -o .env https://raw.githubusercontent.com/askides/aurora/main/deploy/.env.example
```

Open `.env` and set:

- `AURORA_DOMAIN` to your domain, without `https://`.
- `POSTGRES_PASSWORD`, `SESSION_SECRET` and `AURORA_SALT` to three different
  values from `openssl rand -hex 32`.

Then start it:

```bash
docker compose up -d
```

Aurora creates its database tables on the first start. Open
`https://your-domain/signup`, create your account and add a site. The site's
settings give you the snippet to paste into your pages.

To try it on your own machine first, set `AURORA_DOMAIN=localhost` and open
`https://localhost`. The browser will warn about the certificate, because Caddy
signs it itself for `localhost`.

## Close sign-up

Anyone who can open your Aurora can create an account on it. They see only
their own sites, never yours, but they can add sites and fill your database.
Once you have your account, set this in `.env` and run `docker compose up -d`
again:

```bash
AURORA_DISABLE_SIGNUP=true
```

People you invite to a site from its settings can still create an account from
the invitation link.

## Settings

| Variable                | Required          | What it does                                                                    |
| ----------------------- | ----------------- | ------------------------------------------------------------------------------- |
| `DATABASE_URL`          | yes               | Postgres connection string. The user must be able to create tables.             |
| `SESSION_SECRET`        | yes               | Signs the sign-in cookie. Changing it signs everyone out.                       |
| `AURORA_SALT`           | yes in production | Salt for visitor ids. Changing it makes today's returning visitors look new.    |
| `AURORA_IP_HEADER`      | yes in production | The header your proxy puts the visitor's address in, or `none` without a proxy. |
| `AURORA_COUNTRY_HEADER` | no                | The header your proxy puts the visitor's country in, if it is not a known one.  |
| `AURORA_DISABLE_SIGNUP` | no                | `true` closes sign-up after the first account. Invited people can still join.   |
| `PORT`                  | no                | The port Aurora listens on. 3000 by default.                                    |

The compose file sets `DATABASE_URL` and `AURORA_IP_HEADER` for you.

### Visitor addresses

Aurora tells visitors apart by a daily hash of their address and browser, so it
needs the visitor's real address, and behind a proxy that arrives in a header.
Aurora believes only the header you name in `AURORA_IP_HEADER`, because a
client can send any header it likes and only your proxy's is overwritten.

| In front of Aurora            | `AURORA_IP_HEADER` |
| ----------------------------- | ------------------ |
| Caddy, as in the compose file | `x-forwarded-for`  |
| Cloudflare                    | `cf-connecting-ip` |
| nginx with the config below   | `x-real-ip`        |
| Nothing                       | `none`             |

With `none`, no header is believed and visitors are told apart by browser
alone. Aurora refuses to start in production until this is set, and `none` is
only right when browsers reach Aurora directly: behind an HTTPS proxy it makes
Aurora refuse every form.

### Countries

Aurora ships no GeoIP database. The country comes from a header that
Cloudflare (`cf-ipcountry`), Vercel or Fastly add by themselves. Without one of
them in front, the Countries panel stays empty and everything else works.

## Using your own proxy

Remove the `caddy` service from the compose file, publish Aurora's port to the
host by adding `ports: ["127.0.0.1:3000:3000"]` to the `aurora` service, and
point your proxy at it. The proxy must pass on the original host and scheme, or
Aurora refuses every form with a 400. For nginx:

```nginx
location / {
  proxy_pass http://127.0.0.1:3000;
  proxy_set_header Host $host;
  proxy_set_header X-Forwarded-Proto $scheme;
  proxy_set_header X-Real-IP $remote_addr;
}
```

and `AURORA_IP_HEADER=x-real-ip` in `.env`.

To use a Postgres you already run, remove the `postgres` service and set
`DATABASE_URL` on the `aurora` service. Aurora is tested on Postgres 16.

## Upgrading

```bash
docker compose exec postgres pg_dump -U aurora -Fc aurora > aurora-backup.dump
docker compose pull
docker compose up -d
```

Aurora brings its tables up to date when the new version starts; there is no
separate migration step. If an upgrade fails, the container stops and
`docker compose logs aurora` says why.

`latest` follows every release. To stay on one major version, set
`AURORA_VERSION=5` (or an exact version) in `.env`. A new major version can
need a change to your settings, so read its
[release notes](https://github.com/askides/aurora/releases) first.

## Backups

Everything Aurora knows is in Postgres. Back it up on a schedule, and keep the
`.env` file somewhere safe too:

```bash
docker compose exec postgres pg_dump -U aurora -Fc aurora > aurora-$(date +%F).dump
```

To restore into a fresh install, start only the database, load the dump, then
start the rest:

```bash
docker compose up -d postgres
docker compose exec -T postgres pg_restore -U aurora -d aurora --clean --if-exists < aurora-backup.dump
docker compose up -d
```

## Monitoring

`GET /health` answers 200 while Aurora and its database are up and 503
otherwise. Point an uptime monitor at `https://your-domain/health`.
`docker compose ps` shows the same check as `healthy` or `unhealthy`.

## A lost password

Aurora sends no mail, so there is no "forgot password" link. Reset it from the
server and pass the new password on:

```bash
docker compose exec aurora node app/platform/db/reset-password.mjs you@example.com
```

It prints a new password once. Add `--disable-2fa` if the authenticator app and
the recovery codes are gone as well.

## Without Docker

Aurora needs Node 22 and Postgres 16.

```bash
git clone https://github.com/askides/aurora && cd aurora
pnpm install
pnpm build
DATABASE_URL=… SESSION_SECRET=… AURORA_SALT=… AURORA_IP_HEADER=… NODE_ENV=production pnpm start
```

`pnpm start` applies the migrations and then serves on port 3000. Put an HTTPS
proxy in front of it as described above.
