import express from "express";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";
import path from "node:path";
import { FIVE_TS } from "./lib/five_ts.js";
import { ORGANIZATIONS, OPPORTUNITIES } from "./lib/data.js";

// A fresh server per request: the SDK allows one transport per server instance,
// so a shared instance crashes on the second request in stateless mode.
function createServer(): McpServer {
  const server = new McpServer({
    name: "agentic-philanthropy",
    version: "0.1.0"
  });

  server.tool(
    "search_causes",
    "Search for causes and organizations by keyword, cause, or location. Returns a short list with Five Ts summary.",
    {
      query: z.string().describe("Keyword, cause, or organization name. Example: parks, youth, Boston"),
      cause: z.string().optional().describe("Optional cause filter: parks, conservation, youth, education, health"),
      location: z.string().optional().describe("Optional location filter: Boston, MA"),
      limit: z.number().min(1).max(20).default(5)
    },
    async ({ query, cause, location, limit }) => {
      const q = query.toLowerCase();
      const results = ORGANIZATIONS.filter((org) => {
        const matchesQuery =
          org.name.toLowerCase().includes(q) ||
          org.mission.toLowerCase().includes(q) ||
          org.causes.some((c) => c.includes(q));
        const matchesCause = !cause || org.causes.includes(cause.toLowerCase());
        const matchesLocation = !location || org.location?.toLowerCase().includes(location.toLowerCase());
        return matchesQuery && matchesCause && matchesLocation;
      }).slice(0, limit);

      return {
        content: [{
          type: "text",
          text: JSON.stringify({ count: results.length, results }, null, 2)
        }]
      };
    }
  );

  server.tool(
    "get_organization_profile",
    "Get full verified profile for one organization, including Five Ts contributions and trust signals.",
    {
      organizationId: z.string().describe("Organization ID from search_causes. Example: org_parks_example")
    },
    async ({ organizationId }) => {
      const org = ORGANIZATIONS.find((o) => o.id === organizationId);
      if (!org) {
        return { content: [{ type: "text", text: JSON.stringify({ error: "Organization not found", organizationId }) }], isError: true };
      }
      return { content: [{ type: "text", text: JSON.stringify(org, null, 2) }] };
    }
  );

  server.tool(
    "list_giving_opportunities",
    "List concrete giving opportunities filtered by which of the Five Ts the giver wants to contribute.",
    {
      fiveT: z.enum(FIVE_TS).optional().describe("Filter by one of the Five Ts: Time, Talent, Treasure, Trust, Thought"),
      cause: z.string().optional(),
      location: z.string().optional(),
      limit: z.number().min(1).max(20).default(10)
    },
    async ({ fiveT, cause, location, limit }) => {
      const results = OPPORTUNITIES.filter((opp) => {
        const matchesFiveT = !fiveT || opp.fiveTsNeeded.includes(fiveT);
        const matchesCause = !cause || opp.cause.toLowerCase().includes(cause.toLowerCase());
        const matchesLocation = !location || opp.location.toLowerCase().includes(location.toLowerCase());
        return matchesFiveT && matchesCause && matchesLocation;
      }).slice(0, limit);

      return { content: [{ type: "text", text: JSON.stringify({ count: results.length, results }, null, 2) }] };
    }
  );

  server.tool(
    "explain_five_ts",
    "Explain the Agentic Philanthropy Five Ts framework and how to use it for a giving decision.",
    {
      context: z.string().optional().describe("Optional context: parks, board service, youth, disaster relief")
    },
    async ({ context }) => {
      const explanation = {
        framework: "Five Ts: Time, Talent, Treasure, Trust, Thought",
        definition: "Philanthropy is not only money. Agents should match a giver to an opportunity across all five forms of contribution.",
        fiveTs: [
          { type: "Time", prompt: "How much time can you give, and when?" },
          { type: "Talent", prompt: "What skill can you contribute?" },
          { type: "Treasure", prompt: "What financial gift fits, if any?" },
          { type: "Trust", prompt: "What verification do you need to trust this org?" },
          { type: "Thought", prompt: "What idea, learning, or advocacy can you add?" }
        ],
        context: context || "general giving",
        recommendedFlow: ["search_causes", "get_organization_profile", "list_giving_opportunities"]
      };
      return { content: [{ type: "text", text: JSON.stringify(explanation, null, 2) }] };
    }
  );

  return server;
}

const app = express();
app.use(express.json());

app.post("/mcp", async (req, res) => {
  const server = createServer();
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
  res.on("close", () => {
    transport.close();
    server.close();
  });
  try {
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (err) {
    console.error("MCP request failed", err);
    if (!res.headersSent) {
      res.status(500).json({ jsonrpc: "2.0", error: { code: -32603, message: "Internal server error" }, id: null });
    }
  }
});

// Discovery file for agents, served from public/.well-known/mcp.json.
app.get("/.well-known/mcp.json", (_req, res) => {
  res.sendFile(path.join(process.cwd(), "public", ".well-known", "mcp.json"));
});

app.get("/health", (_req, res) => res.json({ status: "ok", version: "0.1.0" }));

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`MCP running on http://localhost:${PORT}/mcp`));
