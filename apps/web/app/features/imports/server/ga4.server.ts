import { createSign } from "node:crypto";
import { normalizeDate, normalizeSource, type ImportData } from "./csv.server";

/**
 * Google Analytics 4, read through the Data API with a service account.
 *
 * A service account rather than an OAuth app because an OAuth app has to be
 * registered with Google by whoever runs this instance, while a service
 * account key is something any GA user can make and grant Viewer on their
 * property in a few clicks. The key is used for this one import and never
 * stored.
 */

type ServiceAccount = { client_email: string; private_key: string };

const SCOPE = "https://www.googleapis.com/auth/analytics.readonly";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const PAGE = 100_000;

export function parseServiceAccount(json: string): ServiceAccount | null {
  try {
    const key = JSON.parse(json) as Partial<ServiceAccount>;

    return typeof key.client_email === "string" && typeof key.private_key === "string"
      ? { client_email: key.client_email, private_key: key.private_key }
      : null;
  } catch {
    return null;
  }
}

const base64url = (value: string | Buffer) => {
  return Buffer.from(value).toString("base64url");
};

async function accessToken(key: ServiceAccount) {
  const now = Math.floor(Date.now() / 1000);

  const unsigned = `${base64url(JSON.stringify({ alg: "RS256", typ: "JWT" }))}.${base64url(
    JSON.stringify({
      iss: key.client_email,
      scope: SCOPE,
      aud: TOKEN_URL,
      iat: now,
      exp: now + 3600,
    }),
  )}`;

  const signature = createSign("RSA-SHA256").update(unsigned).sign(key.private_key);

  const response = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: `${unsigned}.${base64url(signature)}`,
    }),
  });

  if (!response.ok) {
    throw new Error("Google refused the service account key.");
  }

  return ((await response.json()) as { access_token: string }).access_token;
}

type ReportRow = { dimensionValues: { value: string }[]; metricValues: { value: string }[] };

async function report(
  token: string,
  property: string,
  range: { startDate: string; endDate: string },
  dimensions: string[],
  metrics: string[],
) {
  const rows: ReportRow[] = [];

  for (let offset = 0; ; offset += PAGE) {
    const response = await fetch(
      `https://analyticsdata.googleapis.com/v1beta/properties/${property}:runReport`,
      {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: JSON.stringify({
          dateRanges: [range],
          dimensions: dimensions.map((name) => {
            return { name };
          }),
          metrics: metrics.map((name) => {
            return { name };
          }),
          limit: PAGE,
          offset,
        }),
      },
    );

    if (!response.ok) {
      const detail = (await response.json().catch(() => {
        return null;
      })) as { error?: { message?: string } } | null;

      throw new Error(
        detail?.error?.message ??
          "Google Analytics refused the report. Check the property id and that the service account has Viewer access.",
      );
    }

    const body = (await response.json()) as { rows?: ReportRow[]; rowCount?: number };

    rows.push(...(body.rows ?? []));

    if (!body.rows || rows.length >= (body.rowCount ?? 0)) {
      return rows;
    }
  }
}

const int = (value: string | undefined) => {
  return Math.max(0, Math.round(Number(value ?? 0)) || 0);
};

const dateOf = (row: ReportRow) => {
  return normalizeDate(row.dimensionValues[0]?.value ?? "");
};

/** Daily totals, pages and sources for `property` between two dates, inclusive. */
export async function fetchGa4(
  key: ServiceAccount,
  property: string,
  range: { startDate: string; endDate: string },
): Promise<ImportData> {
  const token = await accessToken(key);

  const [days, pages, sources] = await Promise.all([
    report(
      token,
      property,
      range,
      ["date"],
      ["totalUsers", "screenPageViews", "sessions", "engagedSessions", "userEngagementDuration"],
    ),
    report(token, property, range, ["date", "pagePath"], ["screenPageViews", "totalUsers"]),
    report(token, property, range, ["date", "sessionSource"], ["totalUsers"]),
  ]);

  return {
    days: days.flatMap((row) => {
      const date = dateOf(row);

      const [users, views, sessions, engaged, seconds] = row.metricValues.map((metric) => {
        return metric.value;
      });

      return date
        ? [
            {
              date,
              visitors: int(users),
              pageviews: int(views),
              sessions: int(sessions),
              // GA4 has no bounces; a session it did not count as engaged is the nearest thing.
              bounces: Math.max(0, int(sessions) - int(engaged)),
              duration: int(seconds) * 1000,
            },
          ]
        : [];
    }),
    rows: [
      ...pages.flatMap((row) => {
        const date = dateOf(row);

        return date
          ? [
              {
                date,
                kind: "page" as const,
                element: (row.dimensionValues[1]?.value ?? "").slice(0, 2048),
                count: int(row.metricValues[0]?.value),
                visitors: int(row.metricValues[1]?.value),
              },
            ]
          : [];
      }),
      ...sources.flatMap((row) => {
        const date = dateOf(row);
        const visitors = int(row.metricValues[0]?.value);

        return date
          ? [
              {
                date,
                kind: "source" as const,
                element: normalizeSource(row.dimensionValues[1]?.value ?? ""),
                count: visitors,
                visitors,
              },
            ]
          : [];
      }),
    ],
  };
}
