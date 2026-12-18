import { type RouteConfig, index, layout, route } from "@react-router/dev/routes";

export default [
  // Authenticated app shell — the layout loader is the auth gate.
  layout("layouts/app.tsx", [
    index("routes/websites.tsx"),
    route("account", "routes/account.tsx"),
    route("websites/new", "routes/websites.new.tsx"),
    route("websites/:id/edit", "routes/websites.edit.tsx"),
    route("websites/:id/analytics", "routes/analytics.tsx"),
  ]),

  // Public dashboard for websites flagged is_public.
  route("websites/:id/s/analytics", "routes/analytics.public.tsx"),

  // CSV of the dashboard view named by the query string. Owner, or anyone for a
  // public site, like the dashboard itself.
  route("websites/:id/export.csv", "routes/api/export.ts"),

  // An invite to a site. Readable signed out, so it can say what it is for.
  route("invite/:token", "routes/invite.tsx"),

  route("signin", "routes/signin.tsx"),
  route("signin/verify", "routes/signin.verify.tsx"),
  route("signup", "routes/signup.tsx"),
  route("signout", "routes/signout.tsx"),

  // Resource routes hit by the tracker script from third-party origins.
  route("collect", "routes/api/collect.ts"),
  // A fixed path, not `collect/:id`: the duration beacon names its view by the
  // tracker's own ephemeral token in the body, so the event id never has to be
  // handed to a third-party origin in the first place.
  route("collect/duration", "routes/api/collect.duration.ts"),

  // The stats API, authenticated by an API key from the account page.
  route("api/v1/sites", "routes/api/v1.sites.ts"),
  route("api/v1/sites/:id/stats", "routes/api/v1.stats.ts"),

  // The MCP server, for AI assistants, authenticated by the same API keys.
  route("api/mcp", "routes/api/mcp.ts"),

  route("*", "routes/not-found.tsx"),
] satisfies RouteConfig;
