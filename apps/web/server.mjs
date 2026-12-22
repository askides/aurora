/**
 * The production server: `node server.mjs`, after `pnpm build`.
 *
 * This is react-router-serve with one difference, and the difference is why it
 * exists: it can be told there is a proxy in front of it.
 *
 * Nearly every real install has one, terminating HTTPS. The browser then sends
 * `Origin: https://analytics.example.com` while this process is spoken to over
 * plain http, and React Router refuses a form post whose Origin does not match
 * the address the request came in on, as a cross-site forgery. Behind a proxy
 * that was every post: nobody could sign up or sign in. Express only believes
 * the proxy's `X-Forwarded-Proto` and `X-Forwarded-Host` when "trust proxy" is
 * on, and react-router-serve has no way to turn it on.
 */
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createRequestHandler } from "@react-router/express";
import compression from "compression";
import express from "express";
import morgan from "morgan";

process.env.NODE_ENV ??= "production";

const HERE = dirname(fileURLToPath(import.meta.url));
const CLIENT = resolve(HERE, "build/client");
const SERVER_BUILD = resolve(HERE, "build/server/index.js");

/**
 * Whether to believe the forwarding headers.
 *
 * AURORA_IP_HEADER already says what is in front of this process: the header a
 * proxy overwrites, or `none` when there is no proxy. With no proxy the
 * headers are whatever the client typed, so they are ignored.
 */
function behindProxy() {
  return (process.env.AURORA_IP_HEADER ?? "").trim().toLowerCase() !== "none";
}

const port = Number(process.env.PORT) || 3000;
const host = process.env.HOST;

const build = await import(pathToFileURL(SERVER_BUILD).href);
const app = express();

app.disable("x-powered-by");
app.set("trust proxy", behindProxy());
app.use(compression());

// Fingerprinted by the build, so they never change under a name.
app.use("/assets", express.static(resolve(CLIENT, "assets"), { immutable: true, maxAge: "1y" }));
// Everything else in public/, tracker.js included. Revalidated on each use.
app.use(express.static(CLIENT));
app.use(morgan("tiny"));
app.all("/{*splat}", createRequestHandler({ build, mode: process.env.NODE_ENV }));

function onListen(error) {
  if (error) {
    throw error;
  }

  console.log(`aurora: listening on http://${host ?? "localhost"}:${port}`);
}

const server = host ? app.listen(port, host, onListen) : app.listen(port, onListen);

// Stop taking connections and let the requests in flight finish. The database
// pools close on the same signals (see platform/db/client.server.ts), after
// which nothing keeps the process alive.
for (const signal of ["SIGTERM", "SIGINT"]) {
  process.once(signal, () => {
    server.close();
    server.closeIdleConnections();
  });
}
