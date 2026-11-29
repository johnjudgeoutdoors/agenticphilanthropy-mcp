# agenticphilanthropy-mcp

MCP server for AgenticPhilanthropy.com: agent-readable philanthropy using the Five Ts (Time, Talent, Treasure, Trust, Thought).

> **Sample data only.** The organizations and opportunities in `src/lib/data.ts` are fictional and unverified. They let the server build and be tested. Replace them with approved records before pointing real agents at it.

## Run it

```bash
npm install
npm run build
npm start            # http://localhost:3000/mcp
```

For development, `npm run dev` restarts on every change.

## Endpoints

| Path | Purpose |
| --- | --- |
| `POST /mcp` | MCP Streamable HTTP endpoint (stateless) |
| `GET /health` | Health check |
| `GET /.well-known/mcp.json` | Discovery file for agents |

## Tools

- `search_causes`: find organizations by keyword, cause or location
- `get_organization_profile`: one organization's full profile, Five Ts and trust signals
- `list_giving_opportunities`: opportunities filtered by one of the Five Ts
- `explain_five_ts`: the Five Ts framework and a suggested flow

## Layout

```
src/server.ts        server and tool definitions
src/lib/five_ts.ts   Five Ts list and definitions (match the GiveIQ app's canonical copy)
src/lib/data.ts      sample organizations and opportunities
public/.well-known/  discovery file
```
