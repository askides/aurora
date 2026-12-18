import { randomBytes } from "node:crypto";
import { relations, sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  bigint,
  boolean,
  check,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { createId } from "~/platform/db/id";

/**
 * Drizzle has no `@default(cuid())` or `@updatedAt`, so both are explicit here.
 * Every timestamp is `timestamptz` — the timeseries query does
 * `created_at AT TIME ZONE $tz`, which only yields correct buckets when the
 * column stores an instant rather than a naive local time.
 */
const id = () => {
  return text("id")
    .primaryKey()
    .$defaultFn(() => {
      return createId();
    });
};

const createdAt = (precision: 3 | 6) => {
  return timestamp("created_at", { withTimezone: true, precision }).notNull().defaultNow();
};

const updatedAt = (precision: 3 | 6) => {
  return timestamp("updated_at", { withTimezone: true, precision })
    .notNull()
    .defaultNow()
    .$onUpdate(() => {
      return new Date();
    });
};

export const users = pgTable("users", {
  id: id(),
  firstname: text("firstname").notNull(),
  lastname: text("lastname").notNull(),
  email: text("email").notNull().unique(),
  password: text("password").notNull(),
  /**
   * The shared TOTP secret, base32. Readable rather than hashed because
   * checking a code means computing it from the secret; set while enrolling,
   * and in force only once `totp_enabled_at` is.
   */
  totp_secret: text("totp_secret"),
  totp_enabled_at: timestamp("totp_enabled_at", { withTimezone: true, precision: 3 }),
  /** The last 30-second step a code was accepted for, so a code works once. */
  totp_last_step: bigint("totp_last_step", { mode: "number" }),
  /** SHA-256 hashes of the unused recovery codes. */
  recovery_codes: text("recovery_codes")
    .array()
    .notNull()
    .default(sql`'{}'::text[]`),
  created_at: createdAt(3),
  updated_at: updatedAt(3),
});

export const websites = pgTable(
  "websites",
  {
    id: id(),
    name: text("name").notNull(),
    url: text("url").notNull(),
    is_public: boolean("is_public").notNull().default(false),
    /**
     * What the public dashboard's address carries instead of the site id. The
     * id is printed in the tracking snippet on every page of the site, so an
     * address built from it could be worked out by any reader; this cannot,
     * and making a new one takes back every link and embed handed out before.
     * It opens nothing while `is_public` is off.
     */
    share_token: text("share_token")
      .notNull()
      .unique()
      .$defaultFn(() => {
        return randomBytes(16).toString("base64url");
      }),
    /** Addresses and CIDR ranges whose traffic ingest drops. See exclusions.server.ts. */
    excluded_ips: text("excluded_ips")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    /** Path patterns (`/admin/*`) whose traffic ingest drops. */
    excluded_paths: text("excluded_paths")
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    user_id: text("user_id")
      .notNull()
      .references(
        () => {
          return users.id;
        },
        { onDelete: "cascade" },
      ),
    created_at: createdAt(3),
    updated_at: updatedAt(3),
  },
  // Postgres does not index foreign key columns automatically, and deleting a
  // user has to scan this table to cascade.
  (t) => {
    return [index("websites_user_id_idx").on(t.user_id)];
  },
);

/** A pageview or a named custom event; the check constraint below pins both. */
export type EventType = "pageview" | "event";

/**
 * How the visit was acquired. Resolved once at ingest from the referrer host
 * and the utm params, because deriving it at read time would mean carrying the
 * search/social host lists into every breakdown query.
 */
export type ChannelType = "direct" | "search" | "social" | "referral" | "campaign" | "ai";

/**
 * Form factor as the user agent reports it. A guess about the kind of device,
 * which is a different question from how much room the page actually got.
 */
export type DeviceType = "desktop" | "mobile" | "tablet";

/**
 * Bucketed at ingest from the reported screen width in CSS px:
 * `< 640` mobile, `< 1024` tablet, `< 1536` laptop, else desktop.
 */
export type ScreenClass = "mobile" | "tablet" | "laptop" | "desktop";

/** Bounded at ingest to scalars so one event cannot carry a whole document. */
export type EventProps = Record<string, string | number | boolean>;

/**
 * Every dimension is a column on the event.
 *
 * The previous shape normalised them into `metadata` + `event_metadata`, which
 * cost a multi-row upsert on every ingest and two joins on every panel to
 * answer "group by browser". Normalisation pays for values that are large and
 * shared; these are short, low-cardinality strings, so it only bought write
 * amplification and a query layer that could not express `count(DISTINCT
 * visitor_id)` without a subselect.
 */
export const events = pgTable(
  "events",
  {
    id: id(),
    website_id: text("website_id")
      .notNull()
      .references(
        () => {
          return websites.id;
        },
        { onDelete: "cascade" },
      ),
    type: text("type").$type<EventType>().notNull().default("pageview"),
    // Only custom events are named; a pageview is identified by its path.
    name: text("name"),
    path: text("path").notNull(),
    /**
     * The tracker's per-pageview token, the key the duration beacon matches on.
     * It exists so the event id never has to be handed to a third-party origin,
     * and it is null on rows no duration beacon can ever refer to.
     *
     * Ingest contract, enforced by the partial unique index below: mint a fresh
     * token per pageview, leave it null on custom events, and translate a 23505
     * from the insert into a 204 rather than a 500 — the token arrives from an
     * unauthenticated client, so a replayed one is a request to ignore, not an
     * error. Uniqueness is what bounds the duration UPDATE to a single row;
     * without it one replayed beacon rewrites every row sharing the token.
     */
    view_token: text("view_token"),
    /**
     * HMAC over the UTC date, site, IP and user agent. It rotates at midnight
     * UTC, so it is a daily pseudonym rather than a device id — which is both
     * the reason no consent is needed and the definition of "unique visitor"
     * the dashboard reports.
     */
    visitor_id: text("visitor_id").notNull(),
    session_id: text("session_id").notNull(),
    is_new_visitor: boolean("is_new_visitor").notNull().default(false),
    is_new_session: boolean("is_new_session").notNull().default(false),
    is_a_bounce: boolean("is_a_bounce").notNull().default(false),
    // Nullable: "never measured" must stay distinguishable from "lasted 0ms",
    // otherwise unreported pageviews drag the average visit time down.
    duration: doublePrecision("duration"),
    /**
     * How far down the page the visitor got, in whole percent, at its deepest.
     * Written by the same beacon as `duration` and, like it, in no index, so the
     * UPDATE stays HOT. Null where no beacon arrived, kept apart from 0 for the
     * same reason `duration` is.
     */
    scroll_depth: smallint("scroll_depth"),
    // Hostname only, `www.` stripped, self-referrals dropped. The full URL is a
    // path on somebody else's site: PII we would never display and must not
    // keep just because the browser offered it.
    referrer_host: text("referrer_host"),
    channel: text("channel").$type<ChannelType>().notNull(),
    utm_source: text("utm_source"),
    utm_medium: text("utm_medium"),
    utm_campaign: text("utm_campaign"),
    utm_term: text("utm_term"),
    utm_content: text("utm_content"),
    browser: text("browser"),
    /**
     * Major only ("139"). A full version string buckets one row per Chrome
     * patch release and turns the panel into a histogram of noise. Null when
     * UA reduction hides it — the name still counts, which is the bug the old
     * all-or-nothing dimension had.
     */
    browser_version: text("browser_version"),
    os: text("os"),
    os_version: text("os_version"),
    device: text("device").$type<DeviceType>(),
    /**
     * Bucketed from the reported screen width, deliberately kept alongside
     * `device`: the user agent only ever claims a form factor, and it cannot
     * tell a 13" laptop from a 32" monitor — both are `device = 'desktop'`.
     * The screen class is the one that answers "which breakpoint do these
     * readers actually land on", which is the question a layout change needs.
     */
    screen_class: text("screen_class").$type<ScreenClass>(),
    // ISO-3166-1 alpha-2, from edge headers only. Null wherever the deployment
    // has no geo-aware proxy in front, which is a supported setup and must not
    // read as an error anywhere downstream.
    country: text("country"),
    // BCP-47, kept apart from `country`: the browser language says who the
    // reader is, the edge header says where they are, and they disagree often.
    locale: text("locale"),
    props: jsonb("props").$type<EventProps>(),
    /**
     * Split from `currency` so revenue stays summable in SQL; one text column
     * holding "49 EUR" would push parsing into every aggregate.
     *
     * `numeric` rather than `double precision`, which is the one type where
     * that sum is wrong: float8 addition is inexact and non-associative, so a
     * hundred rows totalling 26.99 come back as 26.990000000000027 and the
     * figure changes with the scan order. `sum(numeric)` arrives from pg as a
     * string, so an aggregate annotated `sql<number>` needs `::float8` on the
     * way out — a rounding at the display edge instead of in the ledger.
     */
    revenue: numeric("revenue", { precision: 14, scale: 2, mode: "number" }),
    currency: text("currency"),
    created_at: createdAt(6),
    updated_at: updatedAt(6),
  },
  // The migration also sets `fillfactor = 80` and a tighter autovacuum
  // threshold on this table. Neither is expressible here — drizzle has no
  // table-level storage-parameter API — and drizzle-kit does not read
  // `reloptions` when it introspects, so the hand-written line is invisible to
  // `db:push` rather than a source of churn. It matters because every pageview
  // is UPDATEd at least once by the duration beacon: none of the indexes below
  // touch `duration`, `is_a_bounce` or `updated_at`, so those updates are
  // HOT-eligible and cost no index writes at all, but HOT also needs free space
  // on the same heap page, which a fillfactor of 100 never leaves. Measured on
  // this write pattern it is the difference between 3% and 38% HOT updates at
  // the same total size; the numbers are in the migration.
  //
  // Keep it in mind before adding an index here: putting any of those three
  // columns into a key or a predicate gives that back up.
  (t) => {
    return [
      // Every dashboard panel filters website_id then ranges over created_at,
      // and every pageview metric also filters type so custom events cannot
      // inflate it. type sits in the middle so that qual is an access-path
      // boundary rather than a heap-side filter — Postgres 16 has no skip scan,
      // so a trailing type column would mean reading and discarding every custom
      // event in the window, nine times per dashboard render.
      index("events_website_id_type_created_at_idx").on(t.website_id, t.type, t.created_at),
      // Sessionization reads the visitor's latest event on every single ingest,
      // so this index sits on the write path and cannot be allowed to seq-scan.
      // Descending makes that lookup a one-row backwards walk with no sort.
      //
      // `t.created_at.desc()` and not `desc(t.created_at)`: the latter is the
      // ORDER BY helper and lands in the index as an opaque SQL expression that
      // drizzle-kit cannot match against pg_index, so every `db:push` would drop
      // and rebuild the largest index on the hottest table.
      //
      // `.nullsFirst()` is not redundant. Drizzle defaults a descending index
      // column to NULLS LAST, Postgres defaults `ORDER BY x DESC` to NULLS FIRST,
      // and the planner compares those two literally rather than noticing that
      // the column is NOT NULL — so the default spelling puts a Sort back on top
      // of the scan and the lookup this index exists for stops being sortless.
      index("events_website_id_visitor_id_created_at_idx").on(
        t.website_id,
        t.visitor_id,
        t.created_at.desc().nullsFirst(),
      ),
      // The duration beacon finds its pageview by token, and unique is what keeps
      // that UPDATE to one row: the token is client-supplied over an
      // unauthenticated endpoint, so without it a client can mint N pageviews
      // sharing a token and rewrite all N with one beacon. The predicate names
      // `type` as well as `view_token IS NOT NULL` so the implication "has a
      // token" -> "is a pageview" is held by the database rather than by the
      // ingest route remembering to null the column on custom events; it also
      // keeps the index a fraction of the table, and stops a beacon attaching a
      // duration to a custom event that per-session visit duration would sum.
      // Neither predicate column is ever updated, so this does not cost HOT.
      uniqueIndex("events_website_id_view_token_idx")
        .on(t.website_id, t.view_token)
        .where(sql`${t.view_token} IS NOT NULL AND ${t.type} = 'pageview'`),
      // A second view retroactively clears is_a_bounce on every earlier row of
      // the session, once per ingest, and the bounce rate groups by the same key.
      //
      // That UPDATE must carry `AND is_a_bounce AND type = 'pageview'`: only the
      // session's first pageview can hold the flag, and without the predicate the
      // statement rewrites every prior row of the session on every view — 1225
      // row versions for a 50-view session. Do not express it by making this
      // index partial instead: Postgres counts index predicate columns as
      // modified-attribute blockers, so putting is_a_bounce in the predicate is
      // exactly what would turn the bounce clear into a non-HOT update.
      index("events_website_id_session_id_idx").on(t.website_id, t.session_id),
      // /collect is unauthenticated, so a client could otherwise post a negative
      // or absurd duration and skew a site's average permanently. The upper bound
      // also rejects NaN, which Postgres sorts above every finite value.
      check(
        "events_duration_range",
        sql`${t.duration} IS NULL OR (${t.duration} >= 0 AND ${t.duration} <= 86400000)`,
      ),
      // The four closed sets below are unions in TypeScript, which is a claim
      // about the code that writes the column and says nothing about the column.
      // Every one of them is resolved once at ingest and grouped on at read time,
      // so an unexpected value would not fail anything: it would quietly stop
      // being counted anywhere, which is the failure that takes longest to see.
      check(
        "events_scroll_depth_range",
        sql`${t.scroll_depth} IS NULL OR (${t.scroll_depth} >= 0 AND ${t.scroll_depth} <= 100)`,
      ),
      check("events_type_valid", sql`${t.type} IN ('pageview', 'event')`),
      check(
        "events_channel_valid",
        sql`${t.channel} IN ('direct', 'search', 'social', 'referral', 'campaign', 'ai')`,
      ),
      check(
        "events_device_valid",
        sql`${t.device} IS NULL OR ${t.device} IN ('desktop', 'mobile', 'tablet')`,
      ),
      check(
        "events_screen_class_valid",
        sql`${t.screen_class} IS NULL OR ${t.screen_class} IN ('mobile', 'tablet', 'laptop', 'desktop')`,
      ),
    ];
  },
);

/**
 * A funnel: an ordered list of steps (see features/funnels/shared/steps.ts) counted
 * within each visit. Steps are a small jsonb list rather than a child table:
 * they are only ever read and written whole, alongside the funnel.
 */
export const funnels = pgTable(
  "funnels",
  {
    id: id(),
    website_id: text("website_id")
      .notNull()
      .references(
        () => {
          return websites.id;
        },
        { onDelete: "cascade" },
      ),
    name: text("name").notNull(),
    steps: jsonb("steps").$type<FunnelStepRow[]>().notNull(),
    created_at: createdAt(3),
    updated_at: updatedAt(3),
  },
  (t) => {
    return [index("funnels_website_id_idx").on(t.website_id)];
  },
);

/** Mirrors `FunnelStep` in features/funnels/shared/steps.ts; platform/ cannot import features/. */
export type FunnelStepRow = { kind: "page" | "event"; value: string };

export type Funnel = typeof funnels.$inferSelect;

/**
 * A saved set of dashboard filters. `query` is the filters as the URL carries
 * them (`country=IT&channel=search`), so applying a segment is a navigation
 * and parseFilters stays the one place that reads them.
 */
export const segments = pgTable(
  "segments",
  {
    id: id(),
    website_id: text("website_id")
      .notNull()
      .references(
        () => {
          return websites.id;
        },
        { onDelete: "cascade" },
      ),
    name: text("name").notNull(),
    query: text("query").notNull(),
    created_at: createdAt(3),
    updated_at: updatedAt(3),
  },
  (t) => {
    return [index("segments_website_id_idx").on(t.website_id)];
  },
);

/** A note pinned to a moment on the chart: a launch, a migration, an outage. */
export const annotations = pgTable(
  "annotations",
  {
    id: id(),
    website_id: text("website_id")
      .notNull()
      .references(
        () => {
          return websites.id;
        },
        { onDelete: "cascade" },
      ),
    at: timestamp("at", { withTimezone: true, precision: 3 }).notNull(),
    note: text("note").notNull(),
    created_at: createdAt(3),
    updated_at: updatedAt(3),
  },
  (t) => {
    return [index("annotations_website_id_at_idx").on(t.website_id, t.at)];
  },
);

/**
 * A key for the stats API. Only a SHA-256 of the secret is stored: the key is
 * shown once when it is made and cannot be read back, and a database leak
 * gives nobody a working key. `prefix` is the first characters of the key,
 * kept so the owner can tell their keys apart.
 */
export const apiKeys = pgTable(
  "api_keys",
  {
    id: id(),
    user_id: text("user_id")
      .notNull()
      .references(
        () => {
          return users.id;
        },
        { onDelete: "cascade" },
      ),
    name: text("name").notNull(),
    prefix: text("prefix").notNull(),
    key_hash: text("key_hash").notNull().unique(),
    last_used_at: timestamp("last_used_at", { withTimezone: true, precision: 3 }),
    created_at: createdAt(3),
    updated_at: updatedAt(3),
  },
  (t) => {
    return [index("api_keys_user_id_idx").on(t.user_id)];
  },
);

/**
 * What someone other than a site's owner may do with it: a viewer reads the
 * dashboard, an admin also changes its settings and its members. Only the
 * owner (websites.user_id) can delete or hand over the site.
 */
export type MemberRole = "viewer" | "admin";

export const MEMBER_ROLES = ["viewer", "admin"] as const satisfies readonly MemberRole[];

const memberRoleCheck = (column: AnyPgColumn, name: string) => {
  return check(name, sql`${column} in ('viewer', 'admin')`);
};

/** People a site is shared with, besides its owner. */
export const websiteMembers = pgTable(
  "website_members",
  {
    id: id(),
    website_id: text("website_id")
      .notNull()
      .references(
        () => {
          return websites.id;
        },
        { onDelete: "cascade" },
      ),
    user_id: text("user_id")
      .notNull()
      .references(
        () => {
          return users.id;
        },
        { onDelete: "cascade" },
      ),
    role: text("role").$type<MemberRole>().notNull(),
    created_at: createdAt(3),
    updated_at: updatedAt(3),
  },
  (t) => {
    return [
      uniqueIndex("website_members_website_user_idx").on(t.website_id, t.user_id),
      index("website_members_user_id_idx").on(t.user_id),
      memberRoleCheck(t.role, "website_members_role_check"),
    ];
  },
);

/**
 * A link that adds whoever opens it, signed in, as a member. Aurora sends no
 * mail, so the person inviting passes the link on; the token is kept only as a
 * hash, like an API key, and works once.
 */
export const websiteInvites = pgTable(
  "website_invites",
  {
    id: id(),
    website_id: text("website_id")
      .notNull()
      .references(
        () => {
          return websites.id;
        },
        { onDelete: "cascade" },
      ),
    /** Who it is meant for, as a reminder in the list; not checked on accept. */
    label: text("label").notNull(),
    role: text("role").$type<MemberRole>().notNull(),
    token_hash: text("token_hash").notNull().unique(),
    expires_at: timestamp("expires_at", { withTimezone: true, precision: 3 }).notNull(),
    created_at: createdAt(3),
    updated_at: updatedAt(3),
  },
  (t) => {
    return [
      index("website_invites_website_id_idx").on(t.website_id),
      memberRoleCheck(t.role, "website_invites_role_check"),
    ];
  },
);

export type ImportSource = "csv" | "ga4";

/**
 * History brought in from another tool, as daily totals. Kept apart from
 * `events` because it is aggregated: it can be added to a day's figures but
 * never filtered or split by anything it was not exported with.
 */
export const imports = pgTable(
  "imports",
  {
    id: id(),
    website_id: text("website_id")
      .notNull()
      .references(
        () => {
          return websites.id;
        },
        { onDelete: "cascade" },
      ),
    source: text("source").$type<ImportSource>().notNull(),
    label: text("label").notNull(),
    first_date: date("first_date", { mode: "string" }).notNull(),
    last_date: date("last_date", { mode: "string" }).notNull(),
    created_at: createdAt(3),
    updated_at: updatedAt(3),
  },
  (t) => {
    return [
      index("imports_website_id_idx").on(t.website_id),
      check("imports_source_check", sql`${t.source} in ('csv', 'ga4')`),
    ];
  },
);

/** One row per imported day. `duration` is the day's total visit time in ms. */
export const importedDays = pgTable(
  "imported_days",
  {
    import_id: text("import_id")
      .notNull()
      .references(
        () => {
          return imports.id;
        },
        { onDelete: "cascade" },
      ),
    website_id: text("website_id").notNull(),
    date: date("date", { mode: "string" }).notNull(),
    visitors: integer("visitors").notNull(),
    pageviews: integer("pageviews").notNull(),
    sessions: integer("sessions").notNull(),
    bounces: integer("bounces").notNull(),
    duration: doublePrecision("duration"),
  },
  (t) => {
    return [
      index("imported_days_website_date_idx").on(t.website_id, t.date),
      index("imported_days_import_id_idx").on(t.import_id),
    ];
  },
);

/** Per day, a page or a source with its counts; `kind` says which. */
export const importedRows = pgTable(
  "imported_rows",
  {
    import_id: text("import_id")
      .notNull()
      .references(
        () => {
          return imports.id;
        },
        { onDelete: "cascade" },
      ),
    website_id: text("website_id").notNull(),
    date: date("date", { mode: "string" }).notNull(),
    kind: text("kind").$type<"page" | "source">().notNull(),
    element: text("element").notNull(),
    count: integer("count").notNull(),
    visitors: integer("visitors").notNull(),
  },
  (t) => {
    return [
      index("imported_rows_website_kind_date_idx").on(t.website_id, t.kind, t.date),
      index("imported_rows_import_id_idx").on(t.import_id),
      check("imported_rows_kind_check", sql`${t.kind} in ('page', 'source')`),
    ];
  },
);

/**
 * Daily totals: what the dashboard would compute from `events`, computed once
 * per site per finished UTC day and kept, so a long range reads one row per
 * day instead of every event in it.
 *
 * Every figure here adds up exactly across days, which is what makes this
 * possible without approximations. Counts add trivially. Distinct visitors and
 * sessions add because neither can span two UTC days: `visitor_id` is an HMAC
 * over the UTC date, and sessionization finds the open session through that
 * id, so midnight ends every session. A window's distinct count is therefore
 * the sum of its days' distinct counts.
 *
 * Only whole days that are over come from here; the partial day at each end of
 * a window, and any day not rolled up yet, still read raw events (see
 * rollups.server.ts). A dashboard with dimension filters reads raw events
 * throughout: these totals are per dimension, and a filter crosses two.
 */

/** How far each site has been rolled up: every day before `rolled_until`. */
export const rollupProgress = pgTable("rollup_progress", {
  website_id: text("website_id")
    .primaryKey()
    .references(
      () => {
        return websites.id;
      },
      { onDelete: "cascade" },
    ),
  rolled_until: date("rolled_until", { mode: "string" }).notNull(),
  updated_at: updatedAt(3),
});

const rolledUpSite = () => {
  return text("website_id")
    .notNull()
    .references(
      () => {
        return websites.id;
      },
      { onDelete: "cascade" },
    );
};

/** The headline figures, as sums. `avgDuration` is `duration_sum / timed_sessions`. */
export const dailyTotals = pgTable(
  "daily_totals",
  {
    website_id: rolledUpSite(),
    day: date("day", { mode: "string" }).notNull(),
    pageviews: integer("pageviews").notNull(),
    visitors: integer("visitors").notNull(),
    sessions: integer("sessions").notNull(),
    bounces: integer("bounces").notNull(),
    duration_sum: doublePrecision("duration_sum"),
    timed_sessions: integer("timed_sessions").notNull(),
    // `avgScroll` is `scroll_sum / scrolled_views / 100`.
    scroll_sum: bigint("scroll_sum", { mode: "number" }),
    scrolled_views: integer("scrolled_views").notNull(),
  },
  (t) => {
    return [primaryKey({ columns: [t.website_id, t.day] })];
  },
);

/**
 * One row per panel value per day: every breakdown dimension, plus `goals` for
 * custom events by name. `value` is the column coalesced to '' exactly as the
 * live query groups it, and `count` is in the panel's own unit (pageviews, or
 * sessions for the acquisition panels).
 */
export const dailyBreakdowns = pgTable(
  "daily_breakdowns",
  {
    website_id: rolledUpSite(),
    dimension: text("dimension").notNull(),
    day: date("day", { mode: "string" }).notNull(),
    value: text("value").notNull(),
    count: integer("count").notNull(),
    visitors: integer("visitors").notNull(),
  },
  (t) => {
    // Leads with the dimension: a panel reads one dimension over a day range.
    return [primaryKey({ columns: [t.website_id, t.dimension, t.day, t.value] })];
  },
);

/** Revenue per goal and currency, never merged across currencies. */
export const dailyRevenue = pgTable(
  "daily_revenue",
  {
    website_id: rolledUpSite(),
    day: date("day", { mode: "string" }).notNull(),
    name: text("name").notNull(),
    currency: text("currency").notNull(),
    // Unbounded numeric: a year of a site's sales can outgrow numeric(14,2).
    total: numeric("total").notNull(),
  },
  (t) => {
    return [primaryKey({ columns: [t.website_id, t.day, t.name, t.currency] })];
  },
);

/**
 * Pageviews per quarter hour, for the chart. Not per day: the chart buckets by
 * the viewer's local day or hour, and those start on a quarter hour in UTC in
 * every zone in use (offsets are multiples of 15 minutes), where a UTC day
 * would split one local day across two.
 */
export const quarterViews = pgTable(
  "quarter_views",
  {
    website_id: rolledUpSite(),
    at: timestamp("at", { withTimezone: true }).notNull(),
    views: integer("views").notNull(),
  },
  (t) => {
    return [primaryKey({ columns: [t.website_id, t.at] })];
  },
);

export const usersRelations = relations(users, ({ many }) => {
  return {
    websites: many(websites),
  };
});

export const websitesRelations = relations(websites, ({ one, many }) => {
  return {
    user: one(users, { fields: [websites.user_id], references: [users.id] }),
    events: many(events),
  };
});

export const eventsRelations = relations(events, ({ one }) => {
  return {
    website: one(websites, {
      fields: [events.website_id],
      references: [websites.id],
    }),
  };
});

export type User = typeof users.$inferSelect;
export type Website = typeof websites.$inferSelect;
export type Event = typeof events.$inferSelect;
