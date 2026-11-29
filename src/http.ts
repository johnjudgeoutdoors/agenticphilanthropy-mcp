// Remote MCP server over Streamable HTTP, stateless: a fresh server per request,
// so it runs anywhere (Render, Fly, Railway, Cloud Run, a VPS) and scales horizontally.

import { createServer as createHttpServer, type IncomingMessage, type ServerResponse } from "node:http";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { createServer, ABOUT, SERVER_VERSION } from "./server.js";

const PORT = Number(process.env.PORT ?? 3000);
const PUBLIC_URL = process.env.PUBLIC_URL ?? "https://mcp.agenticphilanthropy.com";

// Agent-readable discovery card, carried over from the first prototype.
const DISCOVERY = {
  name: "Agentic Philanthropy MCP",
  description:
    "Agent-readable philanthropy tools from AgenticPhilanthropy.com: glossary, US nonprofit lookup, grant eligibility screen, AI visibility check, brand health check (Identity, Trust, Persona, Loyalty), and Five Ts snapshot (Time, Talent, Treasure, Trust, Thought).",
  mcp_endpoint: `${PUBLIC_URL}/mcp`,
  transport: "streamable-http",
  version: SERVER_VERSION,
  tools: ["define_term", "lookup_nonprofit", "check_eligibility", "ai_visibility_check", "brand_health_check", "five_ts_snapshot"],
  prompts: ["five_ts_giving_review", "draft_philanthropic_mandate", "persona_card", "retention_plan"],
  auth: "none for v0.1.0; OAuth planned for advisor tools",
  contact: "https://agenticphilanthropy.com",
};
const MAX_BODY = 1_000_000;

function cors(res: ServerResponse) {
  res.setHeader("access-control-allow-origin", "*");
  res.setHeader("access-control-allow-methods", "GET, POST, DELETE, OPTIONS");
  res.setHeader("access-control-allow-headers", "content-type, accept, authorization, mcp-session-id, mcp-protocol-version");
  res.setHeader("access-control-expose-headers", "mcp-session-id");
}

function json(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

async function readBody(req: IncomingMessage): Promise<unknown> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw new Error("Request body too large");
    chunks.push(chunk);
  }
  return chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : undefined;
}

const http = createHttpServer(async (req, res) => {
  cors(res);
  const url = new URL(req.url ?? "/", "http://localhost");

  if (req.method === "OPTIONS") return void res.writeHead(204).end();
  if (url.pathname === "/health") return json(res, 200, { ok: true });
  if (url.pathname === "/" && req.method === "GET") return json(res, 200, ABOUT);
  if (url.pathname === "/.well-known/mcp.json") return json(res, 200, DISCOVERY);
  if (url.pathname !== "/mcp") return json(res, 404, { error: "Not found" });

  if (req.method !== "POST") {
    // Stateless server: no standalone SSE stream and no sessions to delete.
    return json(res, 405, { jsonrpc: "2.0", error: { code: -32000, message: "Method not allowed" }, id: null });
  }

  let body: unknown;
  try {
    body = await readBody(req);
  } catch (err) {
    return json(res, 400, { jsonrpc: "2.0", error: { code: -32700, message: (err as Error).message }, id: null });
  }

  const server = createServer();
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  res.on("close", () => {
    void transport.close();
    void server.close();
  });
  try {
    await server.connect(transport);
    await transport.handleRequest(req, res, body);
  } catch (err) {
    console.error(err);
    if (!res.headersSent) json(res, 500, { jsonrpc: "2.0", error: { code: -32603, message: "Internal error" }, id: null });
  }
});

http.listen(PORT, () => console.log(`Agentic Philanthropy MCP listening on http://localhost:${PORT}/mcp`));
