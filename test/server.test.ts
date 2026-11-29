import { test, before } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";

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
  assert.deepEqual(tools.map((t) => t.name).sort(), ["check_eligibility", "define_term", "five_ts_snapshot", "lookup_nonprofit"]);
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
  assert.deepEqual(prompts.map((p) => p.name).sort(), ["draft_philanthropic_mandate", "five_ts_giving_review"]);
  const p = await client.getPrompt({ name: "draft_philanthropic_mandate", arguments: { conversation_notes: "Wants to fund trails." } });
  assert.match((p.messages[0].content as any).text, /only when the donor approves/);
});
