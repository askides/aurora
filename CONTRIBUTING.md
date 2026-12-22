# Contributing to Aurora

Thanks for helping. Bug reports, fixes and features are all welcome.

## Reporting a bug or asking for a feature

Open an [issue](https://github.com/askides/aurora/issues). For a bug, say which
version you run (the image tag), how you run it (the compose file, your own
proxy, no Docker) and what you did, expected and saw. Logs from
`docker compose logs aurora` help.

Do not open an issue for a security problem. [SECURITY.md](SECURITY.md) says
how to report one privately.

## Setting up

You need Node 22, pnpm 10 and Docker.

```bash
git clone https://github.com/askides/aurora
cd aurora
pnpm install

docker compose up -d --wait postgres      # dev Postgres on host port 5434
cp apps/web/.env.example apps/web/.env
pnpm db:migrate
pnpm db:seed                              # optional: a site with sample data
pnpm dev
```

The app is on `http://localhost:5173`. The readme's
[Layout](README.md#layout) section explains where code goes; `pnpm lint`
enforces it.

## Before you open a pull request

Run what CI runs:

```bash
pnpm lint
pnpm format:check
pnpm typecheck
pnpm test
pnpm build && pnpm test:e2e
```

`pnpm test` skips the suites that need a database when none is reachable, so
keep the dev Postgres running. `pnpm test:e2e` drives the production build in a
browser; [apps/web/e2e/README.md](apps/web/e2e/README.md) has the details.

A change comes with its tests and its docs, in the same commit.

## Commits and pull requests

- Commit messages follow [Conventional Commits](https://www.conventionalcommits.org/)
  with a required scope, all lowercase, no line over 100 characters:
  `fix(web): keep the range after sign-out`. A git hook checks each one.
- Keep a pull request to one change, and its title in the same format. The
  title becomes the line in the release notes, so write it for people who use
  Aurora.
- The type decides the release: `feat` a minor one, `fix` a patch. Do not bump
  versions or edit `CHANGELOG.md`; the release workflow does both.

[AGENTS.md](AGENTS.md) has the full rules, including the pull request
description format. They apply to people and coding agents alike.

## Licence

By contributing you agree that your work is released under the
[MIT licence](LICENSE).
