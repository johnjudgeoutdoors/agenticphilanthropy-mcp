// AI visibility check: can AI agents find a nonprofit's website, read it, and trust
// what they read? A free, quick version of the GiveIQ GPS / Agentic Philanthropy
// Optimization review. Reads the home page plus three well-known files. Never writes.

import { safeFetch, type FetchResult } from "./safeFetch.js";
import { screenEligibility, VERDICT_LABEL, type EligibilityResult } from "./eligibility.js";
import { formatEin, normalizeEin } from "./data/propublica.js";
import { DIAGNOSTIC_URL } from "./glossary.js";

export interface Check {
  id: string;
  label: string;
  pass: boolean | null; // null: not applicable
  detail: string;
  fix?: string;
}

export interface VisibilityResult {
  url: string;
  name: string;
  score: number;
  outOf: number;
  rating: "Agent-ready" | "Partly visible" | "Hard for agents to read";
  checks: Check[];
  topFixes: string[];
  samples: { jsonLd?: string; llmsTxt?: string; robotsTxt?: string };
  agentConnector: boolean;
  eligibility?: { verdict: string; reasons: string[] };
  text: string;
}

const AI_AGENTS = ["GPTBot", "OAI-SearchBot", "ClaudeBot", "Claude-SearchBot", "PerplexityBot", "Google-Extended", "CCBot"];
const ORG_TYPE = /(^|:)(NGO|[A-Za-z]*Organization|Corporation)$/;
const STOP = new Set(["inc", "incorporated", "the", "of", "for", "and", "corp", "corporation", "co", "llc", "ltd", "a", "an", "&"]);

// ---------- small HTML helpers (no dependencies) ----------

const decode = (s: string) =>
  s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&nbsp;/g, " ");

function metaContent(html: string, key: string): string | undefined {
  const re = new RegExp(`<meta[^>]+(?:name|property)=["']${key}["'][^>]*>`, "i");
  const tag = html.match(re)?.[0];
  return tag?.match(/content=["']([^"']*)["']/i)?.[1]?.trim() || undefined;
}

function visibleText(html: string): string {
  return decode(
    html
      .replace(/<(script|style|noscript|svg|template)[\s\S]*?<\/\1>/gi, " ")
      .replace(/<!--[\s\S]*?-->/g, " ")
      .replace(/<[^>]+>/g, " "),
  )
    .replace(/\s+/g, " ")
    .trim();
}

function jsonLdNodes(html: string): any[] {
  const nodes: any[] = [];
  const re = /<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  for (const m of html.matchAll(re)) {
    try {
      const data = JSON.parse(m[1].trim());
      const stack = Array.isArray(data) ? [...data] : [data];
      while (stack.length) {
        const n = stack.shift();
        if (!n || typeof n !== "object") continue;
        nodes.push(n);
        if (Array.isArray(n["@graph"])) stack.push(...n["@graph"]);
      }
    } catch {
      /* malformed JSON-LD counts as missing */
    }
  }
  return nodes;
}

const typesOf = (n: any): string[] => (Array.isArray(n["@type"]) ? n["@type"] : n["@type"] ? [n["@type"]] : []).map(String);

function hasDonateLink(html: string): boolean {
  for (const m of html.matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    if (/donat|\/give\b|giving|support-us|contribute/i.test(m[1]) || /\b(donate|give|support us|contribute)\b/i.test(visibleText(m[2]))) return true;
  }
  return false;
}

// Returns the AI agents that robots.txt blocks from the whole site.
export function blockedAgents(robots: string): string[] {
  const groups: { agents: string[]; rules: string[] }[] = [];
  let current: { agents: string[]; rules: string[] } | null = null;
  for (const rawLine of robots.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*/, "").trim();
    const m = line.match(/^([A-Za-z-]+)\s*:\s*(.*)$/);
    if (!m) continue;
    const [, key, value] = m;
    if (key.toLowerCase() === "user-agent") {
      if (!current || current.rules.length) groups.push((current = { agents: [], rules: [] }));
      current.agents.push(value.toLowerCase());
    } else if (current && /^(dis)?allow$/i.test(key)) {
      current.rules.push(`${key.toLowerCase()}:${value}`);
    }
  }
  const blocksAll = (g: { rules: string[] }) => g.rules.includes("disallow:/") && !g.rules.some((r) => r === "allow:/");
  return AI_AGENTS.filter((agent) => {
    const own = groups.find((g) => g.agents.includes(agent.toLowerCase()));
    if (own) return blocksAll(own);
    const star = groups.find((g) => g.agents.includes("*"));
    return star ? blocksAll(star) : false;
  });
}

const looksLikeHtml = (s: string) => /^\s*(<!doctype|<html|<head|<body)/i.test(s);
const tokens = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter((t) => t && !STOP.has(t));

// ---------- the check ----------

const cache = new Map<string, { at: number; result: VisibilityResult }>();
const CACHE_MS = 10 * 60_000;
const recent: number[] = [];
const MAX_PER_MINUTE = Number(process.env.VISIBILITY_MAX_PER_MINUTE ?? 20);

async function optional(url: string): Promise<FetchResult | null> {
  try {
    return await safeFetch(url);
  } catch {
    return null;
  }
}

const pageCache = new Map<string, { at: number; page: FetchResult }>();

/** Fetch a site's home page once and share it between checks for 10 minutes. */
export async function getHomePage(rawUrl: string): Promise<FetchResult> {
  const raw = /^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`;
  const hit = pageCache.get(raw.toLowerCase());
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.page;
  const page = await safeFetch(raw);
  if (page.status >= 400) throw new Error(`The site returned HTTP ${page.status}.`);
  pageCache.set(raw.toLowerCase(), { at: Date.now(), page });
  return page;
}

export { visibleText, jsonLdNodes, typesOf, tokens, ORG_TYPE };

export async function visibilityCheck(input: { url: string; ein?: string }): Promise<VisibilityResult> {
  const raw = /^https?:\/\//i.test(input.url) ? input.url : `https://${input.url}`;
  const key = `${raw.toLowerCase()}|${input.ein ?? ""}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.result;

  const now = Date.now();
  while (recent.length && now - recent[0] > 60_000) recent.shift();
  if (recent.length >= MAX_PER_MINUTE) throw new Error("Too many visibility checks right now. Try again in a minute.");
  recent.push(now);

  const home = await getHomePage(raw);
  const origin = new URL(home.url).origin;

  const [llms, robots, mcpCard, elig] = await Promise.all([
    optional(`${origin}/llms.txt`),
    optional(`${origin}/robots.txt`),
    optional(`${origin}/.well-known/mcp.json`),
    input.ein ? screenEligibility(input.ein).catch(() => null) : Promise.resolve(null as EligibilityResult | null),
  ]);

  const html = home.body;
  const text = visibleText(html);
  const title = decode(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "").trim();
  const description = metaContent(html, "description") ?? metaContent(html, "og:description");
  const ld = jsonLdNodes(html);
  const orgNode = ld.find((n) => typesOf(n).some((t) => ORG_TYPE.test(t)));
  const irsName = elig?.org?.name;
  const name = (orgNode?.name && String(orgNode.name)) || irsName || title || new URL(origin).hostname;
  const ein = input.ein ? normalizeEin(input.ein) : undefined;

  const checks: Check[] = [];

  checks.push({
    id: "structured_data",
    label: "Structured data describes the organization",
    pass: Boolean(orgNode),
    detail: orgNode
      ? `Found schema.org ${typesOf(orgNode).join(", ")}${orgNode.nonprofitStatus ? `, ${String(orgNode.nonprofitStatus).replace(/^.*\//, "")}` : ""}.`
      : "No schema.org Organization or NGO markup, so agents have to guess at who this is.",
    fix: "Add schema.org NGO markup (JSON-LD) to the home page with the legal name, EIN and nonprofit status.",
  });

  checks.push({
    id: "readable_without_js",
    label: "Readable without JavaScript",
    pass: text.length >= 400,
    detail: text.length >= 400 ? `About ${Math.round(text.split(" ").length / 10) * 10} words of plain text on the home page.` : "Very little plain text on the home page. Many agents do not run JavaScript, so they see an almost empty page.",
    fix: "Put the mission, programs and donate link in plain HTML, not only in JavaScript or images.",
  });

  checks.push({
    id: "description",
    label: "Clear page description",
    pass: Boolean(description && description.length >= 50),
    detail: description ? `"${description.slice(0, 160)}${description.length > 160 ? "..." : ""}"` : "No meta description, so agents summarize the page on their own.",
    fix: "Add a one or two sentence meta description that states the mission and where you work.",
  });

  checks.push({
    id: "donate_link",
    label: "Donate link agents can follow",
    pass: hasDonateLink(html),
    detail: hasDonateLink(html) ? "Found a donate or give link in the page HTML." : "No donate or give link in the page HTML.",
    fix: "Add a plain HTML link to the donate page from the home page.",
  });

  const llmsOk = Boolean(llms && llms.status === 200 && llms.body.trim() && !looksLikeHtml(llms.body));
  checks.push({
    id: "llms_txt",
    label: "llms.txt guide for AI agents",
    pass: llmsOk,
    detail: llmsOk ? "Found /llms.txt." : "No /llms.txt, the short plain-text guide many AI tools look for.",
    fix: "Publish /llms.txt with your mission and links to your key pages.",
  });

  const robotsBody = robots && robots.status === 200 && !looksLikeHtml(robots.body) ? robots.body : "";
  const blocked = blockedAgents(robotsBody);
  checks.push({
    id: "ai_crawlers",
    label: "AI assistants allowed to read the site",
    pass: blocked.length === 0,
    detail: blocked.length ? `robots.txt blocks ${blocked.join(", ")}.` : robotsBody ? "robots.txt does not block the major AI assistants." : "No robots.txt restrictions found.",
    fix: "Unless you mean to, stop blocking AI assistants in robots.txt so they can describe and recommend you.",
  });

  if (ein) {
    const haystack = tokens(`${title} ${orgNode?.name ?? ""} ${text.slice(0, 8000)}`);
    const want = irsName ? tokens(irsName) : [];
    const overlap = want.length ? want.filter((t) => haystack.includes(t)).length / want.length : 0;
    checks.push({
      id: "irs_name_match",
      label: "Name matches IRS records",
      pass: irsName ? overlap >= 0.6 : null,
      detail: irsName
        ? overlap >= 0.6
          ? `The site matches the IRS name "${irsName}".`
          : `The IRS lists "${irsName}", which the site does not clearly show. Agents may not connect the two.`
        : "IRS record unavailable, so the name could not be compared.",
      fix: "Show your legal name, as the IRS lists it, somewhere on the home page or in the footer.",
    });
    const einShown =
      new RegExp(`\\b${ein.slice(0, 2)}-?${ein.slice(2)}\\b`).test(text) || normalizeEin(String(orgNode?.taxID ?? "0")) === ein;
    checks.push({
      id: "ein_published",
      label: "EIN published on the site",
      pass: einShown,
      detail: einShown ? `EIN ${formatEin(ein)} appears on the site.` : `EIN ${formatEin(ein)} does not appear on the home page.`,
      fix: "Publish your EIN in the footer and in your structured data, so agents and donors can verify you.",
    });
  }

  const scored = checks.filter((c) => c.pass !== null);
  const score = scored.filter((c) => c.pass).length;
  const pct = scored.length ? score / scored.length : 0;
  const rating = pct >= 0.8 ? "Agent-ready" : pct >= 0.5 ? "Partly visible" : "Hard for agents to read";
  const topFixes = checks.filter((c) => c.pass === false).slice(0, 3).map((c) => c.fix!);

  let agentConnector = false;
  if (mcpCard && mcpCard.status === 200) {
    try {
      agentConnector = typeof JSON.parse(mcpCard.body) === "object";
    } catch {
      /* not JSON */
    }
  }

  // Ready-to-paste samples for the fixes that failed
  const samples: VisibilityResult["samples"] = {};
  const legalName = irsName ?? name;
  if (!checks.find((c) => c.id === "structured_data")!.pass) {
    samples.jsonLd = `<script type="application/ld+json">\n${JSON.stringify(
      {
        "@context": "https://schema.org",
        "@type": "NGO",
        name: legalName,
        url: origin,
        ...(ein ? { taxID: formatEin(ein) } : {}),
        ...(!elig?.org?.subsection || elig.org.subsection === "501(c)(3)" ? { nonprofitStatus: "https://schema.org/Nonprofit501c3" } : {}),
        description: description ?? "One or two sentences on your mission and where you work.",
      },
      null,
      2,
    )}\n</script>`;
  }
  if (!llmsOk) {
    samples.llmsTxt = `# ${legalName}\n\n> ${description ?? "One sentence on your mission and where you work."}\n\n## Key pages\n- [About](${origin}/about)\n- [Programs](${origin}/programs)\n- [Donate](${origin}/donate)\n- [Contact](${origin}/contact)`;
  }
  if (blocked.length) samples.robotsTxt = blocked.map((a) => `User-agent: ${a}\nAllow: /`).join("\n\n");

  const lines = [`# Agent visibility: ${score} of ${scored.length} for ${name}`, `${rating} · ${home.url}`, ""];
  for (const c of checks) lines.push(`${c.pass === null ? "–" : c.pass ? "✓" : "✗"} **${c.label}**: ${c.detail}`);
  lines.push(`${agentConnector ? "✓" : "–"} Agent connector card (/.well-known/mcp.json): ${agentConnector ? "found" : "not found (optional, for now)"}`);
  if (elig) lines.push("", `**Grant eligibility:** ${VERDICT_LABEL[elig.verdict]}. ${elig.reasons[0] ?? ""}`);
  if (topFixes.length) {
    lines.push("", topFixes.length === 1 ? "## The fix" : `## ${topFixes.length === 2 ? "Two" : "Three"} fixes`);
    topFixes.forEach((f, i) => lines.push(`${i + 1}. ${f}`));
  }
  if (samples.jsonLd) lines.push("", "Structured data to paste into the home page:", "```html", samples.jsonLd, "```");
  if (samples.llmsTxt) lines.push("", "A starting /llms.txt (adjust the links):", "```markdown", samples.llmsTxt, "```");
  if (samples.robotsTxt) lines.push("", "robots.txt lines to allow AI assistants:", "```", samples.robotsTxt, "```");
  lines.push(
    "",
    "This quick check reads the home page and three standard files.",
    `For the full Agentic Philanthropy Optimization review: ${DIAGNOSTIC_URL}`,
  );

  const result: VisibilityResult = {
    url: home.url,
    name,
    score,
    outOf: scored.length,
    rating,
    checks,
    topFixes,
    samples,
    agentConnector,
    eligibility: elig ? { verdict: elig.verdict, reasons: elig.reasons } : undefined,
    text: lines.join("\n"),
  };
  cache.set(key, { at: Date.now(), result });
  return result;
}
