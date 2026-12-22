import { handleMcp } from "~/features/mcp/server/protocol.server";
import type { Route } from "./+types/mcp";

/** The MCP endpoint. POST only; a GET gets the 405 the transport expects. */
export function loader({ request }: Route.LoaderArgs) {
  return handleMcp(request);
}

export function action({ request }: Route.ActionArgs) {
  return handleMcp(request);
}
