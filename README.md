# Agentic Philanthropy MCP

The MCP server for [AgenticPhilanthropy.com](https://agenticphilanthropy.com). It gives philanthropists, philanthropic advisors and the AI agents they use a shared language and a few dependable public-data tools.

This is **Phase 1** (v0.3): public and read-only, with no login and no personal or donor data stored.

## What it exposes

**Tools** (all marked `readOnlyHint`)

| Tool | What it does |
|---|---|
| `define_term` | Glossary definitions with attribution: agentic philanthropy, Charity of One, ASR, Philanthropic Mandate, velocity of giving, the Five Ts, EIC, the human agency rule |
| `lookup_nonprofit` | IRS profile by EIN or name: location, NTEE, 501(c) subsection, ruling date, three most recent 990s |
| `check_eligibility` | First screen for grant eligibility: subsection, IRS Publication 78, automatic revocation. Returns `likely_eligible`, `review_needed` or `not_eligible` |
| `ai_visibility_check` | Can AI agents find, read and trust a nonprofit's site? Checks structured data, plain-text readability, description, donate link, llms.txt, robots.txt rules for AI assistants and, with an EIN, the match with IRS records. Returns a score, the top three fixes and ready-to-paste code |
| `brand_health_check` | Scores a nonprofit's brand on four pillars. **Identity** and **Trust** come from its website and IRS records; **Persona** and **Loyalty** from the organization's own answers (totals and percentages only). Returns pillar scores, the weakest pillar and three 90-day moves (Empower, Innovate, Collaborate). Donor retention is compared with the Fundraising Effectiveness Project's latest figure; other loyalty measures use stated working thresholds |
| `five_ts_snapshot` | A Five Ts profile from 0 to 5 ratings, with two places to start and a link to the GiveIQ diagnostic |

**Resources**: `agentic-philanthropy://glossary` (JSON) and every Markdown file in `content/` as `agentic-philanthropy://content/<name>`. Add the APP spec or field guide excerpts as `.md` files there and they are served with no code change.

**Prompts**: `five_ts_giving_review`, `draft_philanthropic_mandate`, `persona_card` (supporter persona drafts) and `retention_plan` (a 90-day follow-through cadence across the Five Ts).

## Run it

```bash
npm install
npm run fetch-irs   # optional: loads IRS Pub 78 and revocation data into ./data
npm run dev         # http://localhost:3000/mcp
npm test
```

Without the IRS files, `check_eligibility` still works but checks only the 501(c) subsection and says so. Loaded, the two files take roughly 300 to 500 MB of memory; give the host at least 1 GB.

### Use it locally in Claude Desktop

```bash
npm run build
```

Then add to `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "agentic-philanthropy": { "command": "node", "args": ["/path/to/agentic-philanthropy-mcp/dist/stdio.js"] }
  }
}
```

## Deploy it

The HTTP server is stateless Streamable HTTP, so any Node host works. The included `Dockerfile` builds the server and loads IRS data at build time.

- **Render:** `render.yaml` sets build `npm ci && npm run build`, start `npm start`, health check `/health` and Node 22. An existing service whose start command is still `node dist/server.js` also works.
- **Fly.io, Railway or Cloud Run:** deploy the Dockerfile and point a subdomain such as `mcp.agenticphilanthropy.com` at it.
- Endpoints: `/mcp` (MCP), `/health` (`{"ok":true}`), `/.well-known/mcp.json` (agent-readable discovery card). Set `PUBLIC_URL` if the public address is not `https://mcp.agenticphilanthropy.com`.
- **Refresh IRS data monthly** by redeploying, or by running `npm run fetch-irs` on a schedule and restarting.

Then connect it:

- **Claude:** Settings, Connectors, add custom connector, `https://mcp.agenticphilanthropy.com/mcp`. Submit to Anthropic's connector directory once it is stable.
- **ChatGPT:** add as an MCP connector or wrap it with the Apps SDK, which is built on MCP.
- **QM** (`yc-software/qm`): an admin registers it with `PUT /v1/admin/mcp-servers/agentic-philanthropy` and `{"name":"Agentic Philanthropy","url":"https://mcp.agenticphilanthropy.com/mcp","auth":"none","enabled":true}`. Because every tool is read-only, QM's default `annotations` approval policy lets them run without pausing.
- **MCP Registry:** publish a `server.json` to the official registry so clients can discover it.

### How `ai_visibility_check` fetches pages safely

It reads only the home page, `/llms.txt`, `/robots.txt` and `/.well-known/mcp.json`. Requests go to standard web ports only, every resolved address is checked at connect time so private, loopback and cloud metadata addresses are refused (including after redirects), and responses are capped at 2 MB and 8 seconds. Results are cached for 10 minutes per site, and the server allows 20 checks a minute (`VISIBILITY_MAX_PER_MINUTE`). It identifies itself as `AgenticPhilanthropyBot`.

## Skill pack

`skills/` holds three `SKILL.md` skills that pair with the server: `agentic-philanthropy-advisor`, `five-ts-giving-review` and `philanthropic-mandate`. They use the common `name` and `description` frontmatter, so they work as Claude skills and as a QM skill pack. In QM, an admin registers this repository with `POST /v1/admin/skill-packs` (`{"url":"<repo url>","ref":"main","config":{"skillGlobs":["skills/*/SKILL.md"]}}`) and imports them.

## Data sources and terms

- Brand benchmarks live in `src/benchmarks.ts`, each with its source. Update them when a new Fundraising Effectiveness Project report comes out.

- Organization profiles: IRS data via the [ProPublica Nonprofit Explorer API](https://projects.propublica.org/nonprofits/api). Review its terms before commercial use; swap `src/data/propublica.ts` for IRS bulk files or Candid if needed.
- Eligibility: IRS Publication 78 and automatic revocation bulk files from the Tax Exempt Organization Search.

Eligibility results are a first screen, not legal or tax advice. Every result points to the IRS Tax Exempt Organization Search for confirmation.

## Next: Phase 2

OAuth login for advisors, then `create_mandate`, `match_opportunities`, `draft_grant_recommendation`, `velocity_report` and `ninety_day_giving_plan`. Those tools draft and propose; each one that records or recommends will be marked so clients ask a person to approve it first.

## License

MIT for the code. Glossary text and framework content in `content/` and `src/glossary.ts` are © John Judge and GiveIQ LLC and may be quoted with attribution. See `LICENSE`.
