# Security

## Reporting a vulnerability

Please report security problems privately, not in a public issue.

Use GitHub's private reporting: open the repository's
[Security tab](https://github.com/askides/aurora/security/advisories/new) and
choose "Report a vulnerability". Say what the problem is, how to reproduce it
and which version you found it in.

You can expect a first answer within a week. Once a fix is released, the
advisory is published and credits you, unless you would rather it did not.

## Supported versions

Fixes go into the latest release. Upgrade to it before reporting, if you can.

## What counts

Aurora is self-hosted, so the things that matter most are:

- reading or changing another account's sites, data or settings;
- signing in as someone else, or getting past two-factor sign-in;
- forging or deleting a site's analytics from outside, beyond sending it
  pageviews as any visitor's browser can;
- linking a visitor id back to a person, or across days;
- making the server run code or queries of the attacker's choosing.

The settings in [docs/self-hosting.md](docs/self-hosting.md), `AURORA_IP_HEADER`
above all, are part of running Aurora safely. A report that depends on leaving
one unset is still welcome, but is more likely a documentation fix.
