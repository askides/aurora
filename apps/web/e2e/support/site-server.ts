/**
 * A small website for the browser suite to track: every path answers with the
 * same page, which loads the built tracker from the Aurora under test.
 *
 * Which Aurora site the page reports to, and which optional tracker attributes
 * its script tag carries, come in request headers that each test's visitor
 * adds. That keeps the paths the tracker records exactly the paths the test
 * visited.
 */
import { createServer } from "node:http";
import { APP_URL, PAGE_HTML_HEADER, SITE_ID_HEADER, SITE_PORT, TRACKER_ATTRS_HEADER } from "./env";

function escape(value: string) {
  return value.replace(/[&<>"']/g, (char) => {
    return `&#${char.charCodeAt(0)};`;
  });
}

/** Only `aurora-*` attributes, each bare or with a quoted value. */
function trackerAttributes(raw: string | string[] | undefined) {
  const value = Array.isArray(raw) ? raw.join(" ") : (raw ?? "");

  return [...value.matchAll(/(aurora-[a-z0-9-]+)(?:="([^"]*)")?/g)]
    .map(([, name, attr]) => {
      return attr === undefined ? name : `${name}="${escape(attr)}"`;
    })
    .join(" ");
}

function page(path: string, siteId: string, attrs: string) {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>Shop: ${escape(path)}</title>
    <script async defer src="${APP_URL}/tracker.js" aurora-id="${escape(siteId)}" ${attrs}></script>
  </head>
  <body>
    <h1>${escape(path)}</h1>
    <nav>
      <a href="/">Home</a>
      <a href="/pricing">Pricing</a>
      <a href="/blog/hello-world">Blog</a>
      <a href="/admin/panel">Admin</a>
      <a href="https://partner.example/offer?ref=shop">Partner</a>
      <a href="/files/brochure.pdf">Brochure</a>
    </nav>
    <form id="newsletter" action="/subscribed" method="get">
      <input name="email" aria-label="Email" />
      <button type="submit">Subscribe</button>
    </form>
    <button id="buy" type="button">Buy</button>
    <button id="signup" type="button">Sign up</button>
    <button id="spa" type="button">Open the docs</button>
    <script>
      document.getElementById("buy").addEventListener("click", function () {
        aurora("purchase", { props: { plan: "pro" }, revenue: { amount: 49, currency: "EUR" } });
      });
      document.getElementById("signup").addEventListener("click", function () {
        aurora("signup");
      });
      // A client-side route change, the way a single-page app moves between pages.
      document.getElementById("spa").addEventListener("click", function () {
        history.pushState({}, "", "/docs/intro");
        document.querySelector("h1").textContent = "/docs/intro";
      });
    </script>
    <div style="height: 4000px"></div>
    <footer>End of page</footer>
  </body>
</html>`;
}

createServer((request, response) => {
  const url = new URL(request.url ?? "/", "http://site.localhost");
  const siteId = request.headers[SITE_ID_HEADER];

  if (typeof siteId !== "string") {
    // The health check, and anything that did not come through a visitor.
    response.writeHead(200, { "content-type": "text/plain" });
    response.end("e2e site server");

    return;
  }

  response.writeHead(200, { "content-type": "text/html; charset=utf-8" });

  const custom = request.headers[PAGE_HTML_HEADER];

  if (typeof custom === "string") {
    response.end(Buffer.from(custom, "base64").toString("utf8"));

    return;
  }

  response.end(
    page(url.pathname, siteId, trackerAttributes(request.headers[TRACKER_ATTRS_HEADER])),
  );
}).listen(SITE_PORT, "127.0.0.1");
