import { test, before } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import http from "node:http";
import type { AddressInfo } from "node:net";

// Fake IRS bulk files
const dir = mkdtempSync(path.join(tmpdir(), "irs-"));
writeFileSync(path.join(dir, "pub78.txt"), "042104348|HABITAT FOR HUMANITY GREATER BOSTON|BOSTON|MA|United States|PC\n");
writeFileSync(
  path.join(dir, "revocation.txt"),
  "111111111|GONE CHARITY||1 MAIN ST|SPRINGFIELD|MA|01103|US|03|15-May-2020|10-Jun-2020|\n",
);
process.env.IRS_DATA_DIR = dir;

// Fake ProPublica API
const orgs: Record<string, any> = {
  "042104348": { name: "Habitat For Humanity Greater Boston", city: "Boston", state: "MA", ntee_code: "L20", subsection_code: 3, ruling_date: "1985-01-01" },
  "111111111": { name: "Gone Charity", city: "Springfield", state: "MA", subsection_code: 3 },
  "222222222": { name: "Local Rotary Club", city: "Salem", state: "MA", subsection_code: 7 },
};
globalThis.fetch = (async (input: string | URL) => {
  const url = String(input);
  const m = url.match(/organizations\/(\d{9})\.json/);
  if (m) {
    const o = orgs[m[1]];
    if (!o) return new Response("not found", { status: 404 });
    return Response.json({
      organization: { ein: Number(m[1]), ...o },
      filings_with_data: [{ tax_prd_yr: 2024, totrevenue: 5000000, totfuncexpns: 4800000, totassetsend: 9000000 }],
    });
  }
  if (url.includes("search.json")) {
    return Response.json({ organizations: [{ ein: 42104348, name: "Habitat For Humanity Greater Boston", city: "Boston", state: "MA" }] });
  }
  return new Response("?", { status: 500 });
}) as typeof fetch;

let client: Client;
before(async () => {
  const { createServer } = await import("../src/server.ts");
  const [a, b] = InMemoryTransport.createLinkedPair();
  await createServer().connect(a);
  client = new Client({ name: "test", version: "0" });
  await client.connect(b);
});

const textOf = (r: any) => r.content.map((c: any) => c.text).join("\n");

test("lists tools, all read-only", async () => {
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map((t) => t.name).sort(), ["ai_visibility_check", "brand_health_check", "check_eligibility", "define_term", "five_ts_snapshot", "lookup_nonprofit"]);
  for (const t of tools) assert.equal(t.annotations?.readOnlyHint, true, t.name);
});

test("define_term carries attribution", async () => {
  const r: any = await client.callTool({ name: "define_term", arguments: { term: "Charity of One" } });
  assert.match(textOf(r), /coined by John Judge/);
  const all: any = await client.callTool({ name: "define_term", arguments: {} });
  assert.ok(all.structuredContent.entries.length >= 8);
  const miss: any = await client.callTool({ name: "define_term", arguments: { term: "blockchain" } });
  assert.equal(miss.isError, true);
});

test("lookup_nonprofit by EIN and by name", async () => {
  const r: any = await client.callTool({ name: "lookup_nonprofit", arguments: { ein: "04-2104348" } });
  assert.match(textOf(r), /501\(c\)\(3\)/);
  assert.match(textOf(r), /\$5,000,000/);
  const s: any = await client.callTool({ name: "lookup_nonprofit", arguments: { name: "habitat", state: "MA" } });
  assert.equal(s.structuredContent.matches[0].ein, "042104348");
});

test("check_eligibility verdicts", async () => {
  const ok: any = await client.callTool({ name: "check_eligibility", arguments: { ein: "042104348" } });
  assert.equal(ok.structuredContent.verdict, "likely_eligible");
  const revoked: any = await client.callTool({ name: "check_eligibility", arguments: { ein: "111111111" } });
  assert.equal(revoked.structuredContent.verdict, "not_eligible");
  const c7: any = await client.callTool({ name: "check_eligibility", arguments: { ein: "222222222" } });
  assert.equal(c7.structuredContent.verdict, "not_eligible");
  assert.match(textOf(ok), /not legal or tax advice/);
});

test("five_ts_snapshot", async () => {
  const r: any = await client.callTool({
    name: "five_ts_snapshot",
    arguments: { audience: "individual", time: 1, talent: 4, treasure: 5, trust: 2, thought: 3 },
  });
  assert.deepEqual(r.structuredContent.strongest, ["treasure"]);
  assert.deepEqual(r.structuredContent.growthAreas, ["time", "trust"]);
  assert.match(textOf(r), /giveiq\.ai/);
});

test("resources and prompts", async () => {
  const { resources } = await client.listResources();
  const uris = resources.map((r) => r.uri);
  assert.ok(uris.includes("agentic-philanthropy://glossary"));
  assert.ok(uris.includes("agentic-philanthropy://content/five-ts"));
  const { prompts } = await client.listPrompts();
  assert.deepEqual(prompts.map((p) => p.name).sort(), ["draft_philanthropic_mandate", "five_ts_giving_review", "persona_card", "retention_plan"]);
  const p = await client.getPrompt({ name: "draft_philanthropic_mandate", arguments: { conversation_notes: "Wants to fund trails." } });
  assert.match((p.messages[0].content as any).text, /only when the donor approves/);
});

// ---------- AI visibility check ----------

const GOOD_HOME = `<!doctype html><html><head><title>Habitat for Humanity Greater Boston</title>
<meta name="description" content="Habitat for Humanity Greater Boston builds and repairs affordable homes with families across Greater Boston.">
<script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"NGO","name":"Habitat for Humanity Greater Boston","taxID":"04-2104348","nonprofitStatus":"https://schema.org/Nonprofit501c3"}]}</script>
</head><body><main><h1>Habitat for Humanity Greater Boston</h1>
<p>${"We build strength, stability and self-reliance through shelter. ".repeat(12)}</p>
<a href="/donate">Donate</a><footer>EIN 04-2104348</footer></main></body></html>`;
const BARE_HOME = `<!doctype html><html><head><title>Loading</title></head><body><div id="root"></div><script src="/app.js"></script></body></html>`;

function startSite(routes: Record<string, [number, string, string?]>): Promise<{ url: string; close: () => void }> {
  return new Promise((resolve) => {
    const srv = http.createServer((req, res) => {
      const r = routes[req.url ?? "/"];
      if (!r) return void res.writeHead(404, { "content-type": "text/html" }).end("<html>not found</html>");
      res.writeHead(r[0], { "content-type": r[2] ?? "text/html" }).end(r[1]);
    });
    srv.listen(0, "127.0.0.1", () => {
      const { port } = srv.address() as AddressInfo;
      resolve({ url: `http://127.0.0.1:${port}`, close: () => srv.close() });
    });
  });
}

test("ai_visibility_check: an agent-ready site", async () => {
  process.env.ALLOW_PRIVATE_FETCH = "1";
  const site = await startSite({
    "/": [200, GOOD_HOME],
    "/llms.txt": [200, "# Habitat for Humanity Greater Boston\n\n> Affordable homes.", "text/plain"],
    "/robots.txt": [200, "User-agent: *\nDisallow: /admin", "text/plain"],
  });
  try {
    const r: any = await client.callTool({ name: "ai_visibility_check", arguments: { url: site.url, ein: "04-2104348" } });
    const sc = r.structuredContent;
    assert.equal(sc.score, sc.outOf, textOf(r));
    assert.equal(sc.rating, "Agent-ready");
    assert.equal(sc.eligibility.verdict, "likely_eligible");
  } finally {
    site.close();
  }
});

test("ai_visibility_check: a JavaScript-only site that blocks AI assistants", async () => {
  process.env.ALLOW_PRIVATE_FETCH = "1";
  const site = await startSite({
    "/": [200, BARE_HOME],
    "/llms.txt": [200, BARE_HOME], // a 200 that is really the home page must not count
    "/robots.txt": [200, "User-agent: GPTBot\nDisallow: /\n\nUser-agent: ClaudeBot\nDisallow: /", "text/plain"],
  });
  try {
    const r: any = await client.callTool({ name: "ai_visibility_check", arguments: { url: site.url } });
    const sc = r.structuredContent;
    assert.equal(sc.score, 0, textOf(r));
    assert.equal(sc.rating, "Hard for agents to read");
    assert.equal(sc.topFixes.length, 3);
    assert.ok(sc.samples.jsonLd && sc.samples.llmsTxt && sc.samples.robotsTxt);
    assert.match(sc.checks.find((c: any) => c.id === "ai_crawlers").detail, /GPTBot, ClaudeBot/);
    assert.match(textOf(r), /giveiq\.ai/);
  } finally {
    site.close();
  }
});

test("ai_visibility_check refuses private network addresses", async () => {
  delete process.env.ALLOW_PRIVATE_FETCH;
  for (const url of ["http://127.0.0.1/", "http://169.254.169.254/latest/meta-data/", "http://localhost/", "file:///etc/passwd", "http://[::1]/"]) {
    const r: any = await client.callTool({ name: "ai_visibility_check", arguments: { url } });
    assert.equal(r.isError, true, url);
  }
});

test("private address and robots.txt helpers", async () => {
  const { isPrivateAddress } = await import("../src/safeFetch.ts");
  const { blockedAgents } = await import("../src/visibility.ts");
  for (const ip of ["10.1.2.3", "172.20.0.1", "192.168.1.1", "100.64.0.1", "::1", "fd00::1", "::ffff:127.0.0.1"]) assert.equal(isPrivateAddress(ip), true, ip);
  for (const ip of ["8.8.8.8", "151.101.1.1", "2606:4700::1111"]) assert.equal(isPrivateAddress(ip), false, ip);
  assert.deepEqual(blockedAgents("User-agent: *\nDisallow: /"), ["GPTBot", "OAI-SearchBot", "ClaudeBot", "Claude-SearchBot", "PerplexityBot", "Google-Extended", "CCBot"]);
  assert.deepEqual(blockedAgents("User-agent: *\nDisallow: /\n\nUser-agent: ClaudeBot\nAllow: /"), ["GPTBot", "OAI-SearchBot", "Claude-SearchBot", "PerplexityBot", "Google-Extended", "CCBot"]);
  assert.deepEqual(blockedAgents("User-agent: *\nDisallow: /private"), []);
});

// ---------- Brand health check ----------

const BRAND_HOME = GOOD_HOME.replace("<a href=\"/donate\">Donate</a>", "<a href=\"/donate\">Donate</a> <a href=\"/impact\">Our impact</a> <p>Families and volunteers build together.</p>");

test("brand_health_check scores all four pillars and picks the weakest", async () => {
  process.env.ALLOW_PRIVATE_FETCH = "1";
  const site = await startSite({ "/": [200, BRAND_HOME], "/llms.txt": [200, "# Habitat", "text/plain"] });
  try {
    const r: any = await client.callTool({
      name: "brand_health_check",
      arguments: {
        url: site.url,
        ein: "042104348",
        supporter_groups: ["families", "volunteers", "corporate partners"],
        voice_words: ["hopeful", "practical", "local"],
        donor_retention_pct: 35,
        recurring_donor_pct: 8,
        volunteer_return_pct: 55,
        follow_up_days: 10,
        returning_ts: ["treasure", "time"],
      },
    });
    const sc = r.structuredContent;
    const byPillar = Object.fromEntries(sc.pillars.map((p: any) => [p.pillar, p.score]));
    assert.equal(byPillar.identity, 100, textOf(r));
    assert.ok(byPillar.trust >= 50 && byPillar.trust < 100, `trust ${byPillar.trust}`); // http, not https
    assert.ok(byPillar.persona < 100); // corporate partners not on the page
    assert.equal(sc.weakest, "loyalty");
    assert.match(sc.ninetyDayMoves.empower, /48 hours/);
    assert.match(textOf(r), /Fundraising Effectiveness Project/);
    assert.match(textOf(r), /working thresholds/);
    assert.deepEqual(sc.unscored, []);
  } finally {
    site.close();
  }
});

test("brand_health_check leaves Persona and Loyalty unscored without answers", async () => {
  process.env.ALLOW_PRIVATE_FETCH = "1";
  const site = await startSite({ "/": [200, BARE_HOME] });
  try {
    const r: any = await client.callTool({ name: "brand_health_check", arguments: { url: site.url } });
    const sc = r.structuredContent;
    assert.deepEqual(sc.unscored.sort(), ["loyalty", "persona"]);
    assert.ok(["identity", "trust"].includes(sc.weakest));
    assert.match(textOf(r), /Add your main supporter groups/);
    assert.doesNotMatch(textOf(r), /Fundraising Effectiveness Project/); // no retention given, no benchmark cited
  } finally {
    site.close();
  }
});
