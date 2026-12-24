import { type RouteConfig, index, layout, route } from "@react-router/dev/routes";

export default [
  // Authenticated app shell — the layout loader is the auth gate.
  layout("routes/app/layout.tsx", [
    index("routes/app/websites.tsx"),
    route("account", "routes/app/account.tsx"),
    route("websites/new", "routes/app/websites.new.tsx"),
    route("websites/:id/edit", "routes/app/websites.edit.tsx"),
    route("websites/:id/analytics", "routes/app/analytics.tsx"),
  ]),

  // The public dashboard of a shared site, and its CSV, by the site's share link.
  route("share/:token", "routes/public/analytics.public.tsx"),
  route("share/:token/export.csv", "routes/public/export.public.ts"),

  // CSV of the dashboard view named by the query string, for the site's members.
  route("websites/:id/export.csv", "routes/app/export.ts"),

  // An invite to a site. Readable signed out, so it can say what it is for.
  route("invite/:token", "routes/public/invite.tsx"),

  route("signin", "routes/auth/signin.tsx"),
  route("signin/verify", "routes/auth/signin.verify.tsx"),
  route("signup", "routes/auth/signup.tsx"),
  route("signout", "routes/auth/signout.tsx"),

  // Resource routes hit by the tracker script from third-party origins.
  route("collect", "routes/ingest/collect.ts"),
  // A fixed path, not `collect/:id`: the duration beacon names its view by the
  // tracker's own ephemeral token in the body, so the event id never has to be
  // handed to a third-party origin in the first place.
  route("collect/duration", "routes/ingest/collect.duration.ts"),

  // The stats API, authenticated by an API key from the account page.
  route("api/v2/sites", "routes/api/v2.sites.ts"),
  route("api/v2/sites/:id/stats", "routes/api/v2.stats.ts"),
  route("api/v2/sites/:id/timeseries", "routes/api/v2.timeseries.ts"),
  route("api/v2/sites/:id/breakdowns/:dimension", "routes/api/v2.breakdowns.ts"),
  route("api/v2/sites/:id/goals", "routes/api/v2.goals.ts"),
  route("api/v2/sites/:id/funnels", "routes/api/v2.funnels.ts"),

  // The MCP server, for AI assistants, authenticated by the same API keys.
  route("api/mcp", "routes/api/mcp.ts"),

  // Liveness for Docker, orchestrators and uptime monitors. Open to anyone.
  route("health", "routes/health.ts"),

  route("*", "routes/not-found.tsx"),
] satisfies RouteConfig;
