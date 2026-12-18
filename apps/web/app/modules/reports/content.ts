import type { AlertKind, ReportFrequency } from "~/db/schema";
import type { BreakdownRow, Statistics } from "~/modules/analytics/types";

const escapeHtml = (value: string) => {
  return value.replace(/[&<>"']/g, (char) => {
    return `&#${char.charCodeAt(0)};`;
  });
};

const number = (value: number) => {
  return new Intl.NumberFormat("en-US").format(value);
};

/** "+12%", "−3%", or "new" when there was nothing to compare with. */
export function change(current: number, previous: number) {
  if (previous === 0) {
    return current === 0 ? "0%" : "new";
  }

  const percent = Math.round(((current - previous) / previous) * 100);

  return `${percent > 0 ? "+" : percent < 0 ? "−" : ""}${Math.abs(percent)}%`;
}

const points = (delta: number) => {
  return `${delta > 0 ? "+" : delta < 0 ? "−" : ""}${Math.abs(delta)} pts`;
};

const bounceRate = (stats: Statistics) => {
  return stats.sessions === 0 ? 0 : Math.round((stats.bounces / stats.sessions) * 100);
};

const named = (row: BreakdownRow, title: string) => {
  return row.element || (title === "Top sources" ? "Direct / none" : "(unknown)");
};

export type ReportInput = {
  site: string;
  frequency: ReportFrequency;
  period: string;
  stats: Statistics;
  previous: Statistics;
  pages: BreakdownRow[];
  sources: BreakdownRow[];
  /** Absent when AURORA_PUBLIC_URL is not set and no link can be made. */
  link?: string;
};

/**
 * A report as plain text and as simple HTML. Site names, paths and referrers
 * are whatever was tracked or typed, so every one of them is escaped in the
 * HTML part.
 */
export function renderReport(input: ReportInput) {
  const { stats, previous } = input;

  const headline: [string, string, string][] = [
    ["Visitors", number(stats.uniqueVisits), change(stats.uniqueVisits, previous.uniqueVisits)],
    ["Pageviews", number(stats.visits), change(stats.visits, previous.visits)],
    ["Visits", number(stats.sessions), change(stats.sessions, previous.sessions)],
    ["Bounce rate", `${bounceRate(stats)}%`, points(bounceRate(stats) - bounceRate(previous))],
  ];

  const lists: [string, BreakdownRow[]][] = [
    ["Top pages", input.pages.slice(0, 5)],
    ["Top sources", input.sources.slice(0, 5)],
  ];

  const versus = input.frequency === "weekly" ? "the week before" : "the month before";

  const text = [
    `${input.site}, ${input.period}`,
    "",
    ...headline.map(([label, value, delta]) => {
      return `${label}: ${value} (${delta} vs ${versus})`;
    }),
    ...lists.flatMap(([title, rows]) => {
      return [
        "",
        `${title}:`,
        ...(rows.length === 0
          ? ["  nothing yet"]
          : rows.map((row) => {
              return `  ${number(row.count)}  ${named(row, title)}`;
            })),
      ];
    }),
    ...(input.link ? ["", `Dashboard: ${input.link}`] : []),
    "",
    "You get this because you subscribed on your Aurora account page.",
  ].join("\n");

  const cell = "padding:4px 12px 4px 0;font:14px/1.4 system-ui,sans-serif;";

  const html = `<!doctype html><html><body style="margin:0;padding:24px;background:#f8fafc;color:#0f172a">
<div style="max-width:560px;margin:auto;background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:24px">
<h1 style="margin:0 0 4px;font:600 20px/1.3 system-ui,sans-serif">${escapeHtml(input.site)}</h1>
<p style="margin:0 0 20px;color:#64748b;font:14px system-ui,sans-serif">${escapeHtml(input.period)}, compared with ${versus}</p>
<table style="border-collapse:collapse;margin-bottom:20px">${headline
    .map(([label, value, delta]) => {
      return `<tr><td style="${cell}color:#64748b">${label}</td><td style="${cell}font-weight:600">${value}</td><td style="${cell}color:#64748b">${escapeHtml(delta)}</td></tr>`;
    })
    .join("")}</table>
${lists
  .map(([title, rows]) => {
    return `<h2 style="margin:16px 0 6px;font:600 14px system-ui,sans-serif">${title}</h2><table style="border-collapse:collapse">${
      rows.length === 0
        ? `<tr><td style="${cell}color:#64748b">Nothing yet</td></tr>`
        : rows
            .map((row) => {
              return `<tr><td style="${cell}text-align:right;font-variant-numeric:tabular-nums">${number(row.count)}</td><td style="${cell}">${escapeHtml(named(row, title))}</td></tr>`;
            })
            .join("")
    }</table>`;
  })
  .join("\n")}
${input.link ? `<p style="margin:20px 0 0"><a href="${escapeHtml(input.link)}" style="color:#4f46e5;font:14px system-ui,sans-serif">Open the dashboard</a></p>` : ""}
</div>
<p style="max-width:560px;margin:12px auto 0;color:#94a3b8;font:12px system-ui,sans-serif">You get this because you subscribed on your Aurora account page.</p>
</body></html>`;

  const subject = `${input.site}: ${number(stats.uniqueVisits)} visitors, ${input.period}`;

  return { subject, text, html };
}

export function renderAlert(input: {
  site: string;
  kind: AlertKind;
  visitors: number;
  threshold: number;
  link?: string;
}) {
  const what =
    input.kind === "spike"
      ? `${number(input.visitors)} visitors in the last hour, at or above your alert of ${number(input.threshold)}.`
      : `${number(input.visitors)} visitors in the last 24 hours, below your alert of ${number(input.threshold)}. If the site is up, its tracking script may have stopped reporting.`;

  const subject =
    input.kind === "spike" ? `Traffic spike on ${input.site}` : `Traffic drop on ${input.site}`;

  const text = [`${input.site}: ${what}`, ...(input.link ? ["", input.link] : [])].join("\n");

  const html = `<p style="font:14px/1.5 system-ui,sans-serif"><strong>${escapeHtml(input.site)}</strong>: ${escapeHtml(what)}</p>${
    input.link
      ? `<p style="font:14px system-ui,sans-serif"><a href="${escapeHtml(input.link)}">Open the dashboard</a></p>`
      : ""
  }`;

  return { subject, text, html };
}
