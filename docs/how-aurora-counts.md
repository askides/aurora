# How Aurora counts

What each figure on the dashboard means, and where it can surprise you. The
hints on the dashboard give the short version; this page has the rest.

## Daily visitors

Unique visitors per day, added up over the range. It is not a headcount.

Aurora uses no cookies. It tells visitors apart by a one-way hash of the date,
the site, the visitor's IP address and their browser. The date is part of the
hash, so the identifier resets at midnight UTC and yesterday's visitor cannot
be matched with today's. That is what makes the figure consent-free, and it
has three consequences:

- Someone who visits every day for a week counts seven times.
- The day is always a UTC day, whatever time zone the dashboard is showing.
- The ranges are rolling windows that end now, so they always cross at least
  one UTC midnight. Someone who read a page on both sides of it counts twice.
  On the 24 hour range that can be many of your visitors.

The same applies to the Daily visitors column of every panel.

## Sessions

A session is a visit: one person's run of pageviews. It ends after 30 minutes
without a pageview, or at midnight UTC, when the identifier resets.

- A visit that spans midnight UTC counts as two sessions.
- Goals join the session that is open. They never start one or keep one alive.

## Bounce rate

The share of sessions that viewed a single page.

- The change against the previous period is in percentage points, because the
  difference between two rates is not itself a rate.
- Each half of a visit split by midnight UTC counts as a bounce if it viewed
  one page.

## Avg. visit

Time on page, added up within a visit, then averaged over the visits that
reported any. A five page visit counts once.

- A page is timed only when its closing beacon arrives. Many content blockers
  refuse that beacon, and it is never sent when the system closes a tab. So
  this figure covers fewer visits than Sessions does, and misses more of the
  ones that ended abruptly.
- A visit that timed two of its five pages contributes two pages of time.
- The change against the previous period is a difference in time, not a
  percentage.
- When no pageview in the range reported a duration, the tile shows no value.
  That is different from an average of zero.

## Scroll depth

How far down the page visitors got, on average. Each pageview counts its
deepest point as a share of the page's height. A page that fits on screen
counts as read to the bottom.

It is reported by the same beacon as visit time, with the same gaps. Views
with no reported depth are left out; they are not counted as zero. Filter by a
page to see how far that page is read.

## The chart

The preset ranges are rolling windows. They do not start on the hour or the
day the chart groups by, so the first and last points cover part of an hour or
day. A low point at either end may be the edge of the range and not a drop in
traffic. The peak is read from the same points.

## Pages

- **Top** counts every view of a page.
- **Entry** counts visits by the page they started on.
- **Exit** counts visits by the last page they viewed inside the range. A visit
  still running when the range ends counts its latest page.

Clicking an entry page keeps every page of the visits that started there.

## Sources

Where visits came from, counted once per visit at the pageview that started
it.

**Channel** sorts each arrival into one of six groups:

| Channel                  | When                                                                                                                  |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------- |
| AI assistants            | The visit came from a chatbot such as ChatGPT or Perplexity, by its host or by the `utm_source` it adds to its links. |
| Campaign                 | The link carried any other utm parameters.                                                                            |
| Search, Social, Referral | By the site the visitor came from.                                                                                    |
| Direct                   | No referrer could be read.                                                                                            |

- Read Direct as "no referrer was readable", not as "typed the address".
- "No referrer" on the Referrer tab is the Direct group plus campaign links
  that arrived without a referrer. The two tabs do not add up the same way.
- When a session restarts after 30 minutes and the visitor carries on through
  a link inside your site, the new session keeps the source of the one it
  continues. That source is then counted twice for one visit.
- A session that restarts at midnight UTC cannot keep its source, because the
  identifier has reset. It is counted as Direct.
- The Sessions column counts visits that started inside the range. The
  Sessions tile counts every visit active in it. The rows therefore add up to
  slightly less than the tile.

## Campaigns

The utm parameters on the link a visit arrived through, counted once per
visit.

- Only the pageview that started the visit is read. A utm parameter on a link
  inside your site is not counted.
- Visits with no utm parameters are not listed. To see what share of visits
  came through a campaign, look at the Campaign row under Sources.
- As under Sources, the Sessions column counts visits that started inside the
  range.

## Goals and properties

Goals are the events your site sends with `aurora("name")`. Properties are the
props sent with them, as in `aurora("purchase", { props: { plan: "pro" } })`.
The Properties card has one tab per property, busiest first. Each row is a
value and how many events carried it, across every goal that used that
property.

## Funnels

Each step counts the visits that reached it after reaching the step before,
in order, within one visit.

- A visit is the longest span Aurora can follow. A funnel finished on another
  day counts as a drop-off.
- The percentage on each step is against the first step. The drop under it is
  against the step before.

## The bars behind each row

The shading behind a row is drawn relative to the longest row, not to the
total. The top row is always full width, whatever share of the site it holds.
The bars show the shape of the list; the figures are the counts.
