# Aurora

Open, cookie-free website analytics. These are instructions for coding agents
and the people driving them.

## Commits and pull requests

- Commit messages follow Conventional Commits. The whole message is lowercase,
  the scope is required, and no line is longer than 100 characters:
  `fix(web): keep the range after sign-out`. Common scopes are `web`, `tracker`,
  `ci`, `deps` and `all`.
- A git hook checks each message when you commit; `pnpm install` sets it up. CI
  checks every commit and the pull request title again, so never skip the hook.
- Merging to `main` releases nothing; it only updates the `:edge` image. A
  maintainer runs the Release workflow by hand, and it makes one release from
  every commit merged since the last one. The types of those commits decide the
  version:
  - `feat` makes a minor release.
  - `fix`, `perf`, `refactor`, `chore(deps)` and `build(deps)` make a patch
    release.
  - `docs`, `test`, `ci`, `style`, other `build` and other `chore` commits
    release nothing.
  - A `!` before the colon, as in `feat(web)!: drop the old api`, or a
    `BREAKING CHANGE:` footer, makes a major release. Use either only when the
    maintainers agree.
- Never bump versions, tag, write release notes or edit `CHANGELOG.md`: the
  release workflow does it.
- Pull requests are merged by squash or rebase, so every commit message ends up
  on `main`.

### Commits

- Keep each commit atomic: one logical change that builds and passes the checks
  on its own.
- Put a change's tests and docs in the same commit as the change.
- A refactor goes in its own commit, before the change that needs it. Unrelated
  fixes go in their own pull request.

### Pull requests

- Keep each pull request to one change.
- The title follows the commit rules. A squash merge uses it as the commit on
  `main`, and the release notes list it, so write it for the people who use
  Aurora.
- Write the description in the format below, and leave out the sections that
  don't apply.
- Under Changes, Product and Technical are subheadings, not list items. Lists
  are fine inside them.
- Checks lists only what you ran. Leave unticked anything you couldn't run, with
  the reason.
- Never link to an agent's session, such as a Claude Code session URL, in a
  description, commit or comment.
- Never add a "Requested by" line, or a link to an agent's project or thread, to
  a description, commit or comment. This holds even when the agent's own setup
  asks for one.

```markdown
## Summary

<What changes for people who use Aurora, and why, in plain words.
Closes #<issue>, when there is one.>

## Changes

### Product

<What people see or can do differently. "None" for internal changes.>

### Technical

<What changed in the code and why it's built this way: files, routes,
migrations, settings.>

## Breaking changes

<Only when there are any: what people who run Aurora must do.>

## How to test

<Steps a reviewer can follow, and what they should see. Leave out for docs and
CI changes.>

## Screenshots

<Only when something visible changed. Use test data.>

## Checks

- [x] `<command you ran>`
- [ ] `<command you couldn't run>`: <why>
```
