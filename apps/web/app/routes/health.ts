import { databaseAnswers } from "~/platform/health.server";

/**
 * GET /health — for Docker, an orchestrator or an uptime monitor.
 *
 * 200 while the server is up and its database answers, 503 otherwise. Open to
 * anyone, so it says nothing beyond that.
 */
export async function loader() {
  const ok = await databaseAnswers();

  return Response.json(
    { status: ok ? "ok" : "unavailable" },
    { status: ok ? 200 : 503, headers: { "Cache-Control": "no-store" } },
  );
}
