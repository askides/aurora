import { userForKey } from "~/features/api-keys/server/keys.server";
import { callTool, TOOLS, ToolError } from "./tools.server";

/**
 * A stateless MCP server over Streamable HTTP, answering every request with
 * plain JSON. It speaks the 2026-07-28 revision (no handshake, version in each
 * request's _meta, server/discover) and the earlier ones (initialize, then
 * requests), since clients of both are in use. Nothing is kept between
 * requests, so it runs on any number of replicas.
 */

const CURRENT = "2026-07-28";

export const SUPPORTED_VERSIONS = [CURRENT, "2025-11-25", "2025-06-18", "2025-03-26"];
const SERVER_INFO = { name: "aurora", title: "Aurora analytics", version: "1.0.0" };

const INSTRUCTIONS =
  "Read-only access to this Aurora's cookie-free website analytics. Call list_sites first, then get_stats or get_timeseries with a site id.";

type Message = {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
};

const result = (id: Message["id"], body: Record<string, unknown>) => {
  return {
    jsonrpc: "2.0",
    id,
    result: {
      resultType: "complete",
      ...body,
      _meta: { "io.modelcontextprotocol/serverInfo": SERVER_INFO },
    },
  };
};

const failure = (id: Message["id"], code: number, message: string, data?: unknown) => {
  return {
    jsonrpc: "2.0",
    id: id ?? null,
    error: { code, message, ...(data === undefined ? {} : { data }) },
  };
};

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store", ...headers } });
};

/** The version a request asks for, from its _meta (2026-07-28 on) or the HTTP header. */
function requestedVersion(request: Request, message: Message) {
  const meta = message.params?._meta as Record<string, unknown> | undefined;
  const fromMeta = meta?.["io.modelcontextprotocol/protocolVersion"];

  return typeof fromMeta === "string" ? fromMeta : request.headers.get("mcp-protocol-version");
}

export async function answer(message: Message, uid: string, request: Request) {
  const { id, method } = message;

  if (method === "initialize") {
    const asked = message.params?.protocolVersion;

    const legacy = SUPPORTED_VERSIONS.filter((version) => {
      return version !== CURRENT;
    });

    return result(id, {
      protocolVersion: typeof asked === "string" && legacy.includes(asked) ? asked : legacy[0],
      capabilities: { tools: { listChanged: false } },
      serverInfo: SERVER_INFO,
      instructions: INSTRUCTIONS,
    });
  }

  const version = requestedVersion(request, message);

  if (version && !SUPPORTED_VERSIONS.includes(version)) {
    return failure(id, -32_022, "Unsupported protocol version", {
      supported: SUPPORTED_VERSIONS,
      requested: version,
    });
  }

  switch (method) {
    case "server/discover": {
      return result(id, {
        supportedVersions: SUPPORTED_VERSIONS,
        capabilities: { tools: {} },
        instructions: INSTRUCTIONS,
        ttlMs: 3_600_000,
        cacheScope: "public",
      });
    }

    case "ping": {
      return result(id, {});
    }

    case "tools/list": {
      return result(id, { tools: TOOLS, ttlMs: 3_600_000, cacheScope: "public" });
    }

    case "tools/call": {
      const name = String(message.params?.name ?? "");
      const args = (message.params?.arguments ?? {}) as Record<string, unknown>;

      if (
        !TOOLS.some((tool) => {
          return tool.name === name;
        })
      ) {
        return failure(id, -32_602, `Unknown tool: ${name}`);
      }

      try {
        const output = await callTool(uid, name, args);

        return result(id, {
          content: [{ type: "text", text: JSON.stringify(output) }],
          structuredContent: output,
          isError: false,
        });
      } catch (error) {
        if (error instanceof ToolError) {
          return result(id, { content: [{ type: "text", text: error.message }], isError: true });
        }

        throw error;
      }
    }

    default: {
      return failure(id, -32_601, `Method not found: ${method}`);
    }
  }
}

/** POST /api/mcp. Authenticated by an API key, as the stats API is. */
export async function handleMcp(request: Request) {
  if (request.method !== "POST") {
    // No server-to-client stream to offer, so GET is not supported.
    return new Response(null, { status: 405, headers: { Allow: "POST" } });
  }

  const match = /^Bearer\s+(\S+)$/i.exec(request.headers.get("authorization") ?? "");
  const uid = match ? await userForKey(match[1]) : null;

  if (!uid) {
    return json(
      failure(null, -32_001, "Missing or invalid API key. Create one on your Aurora account page."),
      401,
      {
        "WWW-Authenticate": 'Bearer realm="aurora"',
      },
    );
  }

  let message: Message;

  try {
    message = (await request.json()) as Message;
  } catch {
    return json(failure(null, -32_700, "Parse error"), 400);
  }

  if (
    Array.isArray(message) ||
    typeof message !== "object" ||
    message === null ||
    message.jsonrpc !== "2.0"
  ) {
    return json(failure(null, -32_600, "Invalid request: send one JSON-RPC 2.0 message"), 400);
  }

  // Notifications and responses get no answer.
  if (message.id === undefined || message.method === undefined) {
    return new Response(null, { status: 202 });
  }

  return json(await answer(message, uid, request));
}
