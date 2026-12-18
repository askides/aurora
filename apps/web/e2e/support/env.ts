/** Where the browser suite runs its two servers, shared by the config and the fixtures. */
export const APP_PORT = Number(process.env.E2E_APP_PORT ?? 4173);
export const SITE_PORT = Number(process.env.E2E_SITE_PORT ?? 4174);

export const APP_URL = `http://localhost:${APP_PORT}`;

/**
 * The stand-in for a customer's website, which loads the built tracker from
 * APP_URL. A `.localhost` name resolves to the loopback address in Chromium,
 * so the tracker's requests stay inside one address space, as they would on a
 * real site talking to a real Aurora, and the name is one a site can be
 * registered under.
 */
export const SITE_HOST = "site.localhost";
export const SITE_URL = `http://${SITE_HOST}:${SITE_PORT}`;

export const IP_HEADER = "x-e2e-client-ip";
export const COUNTRY_HEADER = "x-e2e-country";

/** Which Aurora site the site server's pages report to, set per visitor. */
export const SITE_ID_HEADER = "x-e2e-site-id";

/** Extra attributes for the tracker's script tag, such as `aurora-outbound`. */
export const TRACKER_ATTRS_HEADER = "x-e2e-tracker-attrs";

/** A whole page for the site server to answer with, base64 encoded. */
export const PAGE_HTML_HEADER = "x-e2e-page-html";
