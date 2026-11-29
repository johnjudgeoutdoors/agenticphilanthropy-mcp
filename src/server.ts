import { readdirSync, readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { GLOSSARY, findTerm, formatEntry, SITE_URL, BOOK_URL } from "./glossary.js";
import { getOrganization, searchOrganizations, normalizeEin, formatEin } from "./data/propublica.js";
import { pub78Lookup, revocationLookup, irsDataAvailable } from "./data/irs.js";
import { fiveTsSnapshot, TS } from "./fiveTs.js";

export const SERVER_NAME = "agentic-philanthropy";
export const SERVER_VERSION = "0.1.0";

const INSTRUCTIONS = `Agentic Philanthropy tools for philanthropists and philanthropic advisors, from ${SITE_URL}.
All tools are read-only. They look things up and draft profiles; they never move money or commit anyone to anything.
When you use a glossary term, keep its attribution. Eligibility results are a first screen, not legal or tax advice:
tell the person to confirm in the IRS Tax Exempt Organization Search before making a grant.`;

const contentDir = fileURLToPath(new URL("../content/", import.meta.url));

const text = (t: string) => ({ type: "text" as const, text: t });
const usd = (n?: number) => (n === undefined ? "n/a" : `$${Math.round(n).toLocaleString("en-US")}`);
const fail = (msg: string) => ({ content: [text(msg)], isError: true });

export function createServer(): McpServer {
  const server = new McpServer(
    { name: SERVER_NAME, version: SERVER_VERSION, title: "Agentic Philanthropy", websiteUrl: SITE_URL },
    { instructions: INSTRUCTIONS },
  );

  // ---------- Tools ----------

  server.registerTool(
    "define_term",
    {
      title: "Define an Agentic Philanthropy term",
      description:
        "Look up a term from the Agentic Philanthropy glossary (agentic philanthropy, Charity of One, Agentic Social Responsibility, Philanthropic Mandate, velocity of giving, the Five Ts, EIC). Omit the term to list every entry. Keep the attribution when quoting a definition.",
      inputSchema: { term: z.string().optional().describe("The term to define, for example 'Charity of One'") },
      annotations: { readOnlyHint: true, openWorldHint: false, idempotentHint: true },
    },
    async ({ term }) => {
      if (!term) {
        const list = GLOSSARY.map((e) => `- **${e.term}**: ${e.definition}`).join("\n");
        return {
          content: [text(`# Agentic Philanthropy glossary\n\n${list}\n\nFull glossary: ${SITE_URL}/glossary`)],
          structuredContent: { entries: GLOSSARY.map(({ slug, term, definition, attribution, status }) => ({ slug, term, definition, attribution, status })) },
        };
      }
      const entry = findTerm(term);
      if (!entry) {
        return fail(`"${term}" is not in the Agentic Philanthropy glossary. Available terms: ${GLOSSARY.map((e) => e.term).join(", ")}.`);
      }
      return { content: [text(formatEntry(entry))], structuredContent: { ...entry } };
    },
  );

  server.registerTool(
    "lookup_nonprofit",
    {
      title: "Look up a US nonprofit",
      description:
        "Find a US nonprofit by EIN or by name and return its IRS profile: location, NTEE code, 501(c) subsection, ruling date, and revenue, expenses and assets from its three most recent 990 filings. Searching by name returns up to ten matches with their EINs.",
      inputSchema: {
        ein: z.string().optional().describe("Employer Identification Number, with or without the dash"),
        name: z.string().optional().describe("Organization name to search for, used when no EIN is given"),
        state: z.string().length(2).optional().describe("Two-letter state code to narrow a name search"),
      },
      annotations: { readOnlyHint: true, openWorldHint: true, idempotentHint: true },
    },
    async ({ ein, name, state }) => {
      try {
        if (ein) {
          const org = await getOrganization(ein);
          if (!org) return fail(`No organization found for EIN ${formatEin(normalizeEin(ein))}.`);
          const filings = org.filings.length
            ? org.filings.map((f) => `- ${f.year}: revenue ${usd(f.revenue)}, expenses ${usd(f.expenses)}, assets ${usd(f.assets)}`).join("\n")
            : "- No 990 financial data on file.";
          const body = [
            `# ${org.name}`,
            `EIN ${formatEin(org.ein)} · ${[org.city, org.state].filter(Boolean).join(", ")}`,
            `Subsection: ${org.subsection ?? "unknown"} · NTEE: ${org.nteeCode ?? "unknown"} · Ruling date: ${org.rulingDate ?? "unknown"}`,
            "",
            "Recent filings:",
            filings,
            "",
            `Profile: ${org.profileUrl}`,
            "Data: IRS filings via ProPublica Nonprofit Explorer.",
          ].join("\n");
          return { content: [text(body)], structuredContent: { organization: org } };
        }
        if (name) {
          const hits = await searchOrganizations(name, state);
          if (!hits.length) return fail(`No organizations matched "${name}"${state ? ` in ${state.toUpperCase()}` : ""}.`);
          const list = hits.map((h) => `- ${h.name} (${[h.city, h.state].filter(Boolean).join(", ")}) · EIN ${formatEin(h.ein)}`).join("\n");
          return {
            content: [text(`Matches for "${name}":\n${list}\n\nCall lookup_nonprofit with an EIN for the full profile.`)],
            structuredContent: { matches: hits },
          };
        }
        return fail("Give an EIN or a name to look up.");
      } catch (err) {
        return fail(`The nonprofit data source could not be reached: ${(err as Error).message}`);
      }
    },
  );

  server.registerTool(
    "check_eligibility",
    {
      title: "Screen a nonprofit for grant eligibility",
      description:
        "First-pass screen of whether an organization can receive tax-deductible grants, such as donor-advised fund grants: its 501(c) subsection, whether it appears in IRS Publication 78, and whether its exemption was automatically revoked. Returns likely_eligible, review_needed or not_eligible with reasons. Not legal or tax advice.",
      inputSchema: { ein: z.string().describe("Employer Identification Number, with or without the dash") },
      annotations: { readOnlyHint: true, openWorldHint: true, idempotentHint: true },
    },
    async ({ ein: einInput }) => {
      const ein = normalizeEin(einInput);
      if (ein.length !== 9) return fail("An EIN has nine digits.");
      const reasons: string[] = [];
      let org = null;
      try {
        org = await getOrganization(ein);
      } catch (err) {
        reasons.push(`Organization profile unavailable (${(err as Error).message}).`);
      }
      const [pub78, revocation] = await Promise.all([pub78Lookup(ein), revocationLookup(ein)]);
      const is501c3 = org?.subsection === "501(c)(3)";

      let verdict: "likely_eligible" | "review_needed" | "not_eligible";
      if (revocation && !revocation.reinstatementDate) {
        verdict = "not_eligible";
        reasons.push(`Tax-exempt status was automatically revoked${revocation.revocationDate ? ` on ${revocation.revocationDate}` : ""} and no reinstatement is recorded.`);
      } else if (pub78?.listed) {
        verdict = "likely_eligible";
        reasons.push(`Listed in IRS Publication 78${pub78.codes ? ` (deductibility code ${pub78.codes})` : ""}.`);
        if (revocation?.reinstatementDate) reasons.push(`Exemption was revoked and later reinstated on ${revocation.reinstatementDate}.`);
      } else if (pub78 && !pub78.listed) {
        verdict = is501c3 ? "review_needed" : "not_eligible";
        reasons.push("Not listed in IRS Publication 78.");
        if (is501c3) reasons.push("It is a 501(c)(3), so it may be a church, a group-exemption subordinate or newly recognized. Confirm before granting.");
      } else {
        verdict = is501c3 ? "review_needed" : org ? "not_eligible" : "review_needed";
        reasons.push("IRS Publication 78 and revocation data are not loaded on this server, so only the subsection was checked.");
      }
      if (org) reasons.push(`IRS subsection: ${org.subsection ?? "unknown"}.`);
      if (org && !is501c3 && org.subsection) reasons.push("Only 501(c)(3) public charities and some other organizations can generally receive deductible grants.");

      const label = { likely_eligible: "Likely eligible", review_needed: "Review needed", not_eligible: "Not eligible" }[verdict];
      const body = [
        `# ${label}: ${org?.name ?? "EIN " + formatEin(ein)}`,
        ...reasons.map((r) => `- ${r}`),
        "",
        "Confirm in the IRS Tax Exempt Organization Search before making a grant: https://apps.irs.gov/app/eos/",
        "This is a first screen, not legal or tax advice.",
      ].join("\n");
      return {
        content: [text(body)],
        structuredContent: {
          ein,
          name: org?.name ?? null,
          verdict,
          reasons,
          checked: { subsection: Boolean(org), ...irsDataAvailable() },
        },
      };
    },
  );

  const rating = z.number().int().min(0).max(5).optional();
  server.registerTool(
    "five_ts_snapshot",
    {
      title: "Five Ts snapshot",
      description:
        "Build a quick Five Ts profile (Time, Talent, Treasure, Trust, Thought) for a donor or an organization from 0 to 5 ratings, naming its strongest Ts and two places to start. Ask the person for the ratings rather than guessing them. Points to the full GiveIQ diagnostic.",
      inputSchema: {
        audience: z.enum(["individual", "organization"]).describe("Whether the profile is for a person or an organization"),
        time: rating.describe("0 to 5"),
        talent: rating.describe("0 to 5"),
        treasure: rating.describe("0 to 5"),
        trust: rating.describe("0 to 5"),
        thought: rating.describe("0 to 5"),
        notes: z.string().optional().describe("Anything the person said about their giving"),
      },
      annotations: { readOnlyHint: true, openWorldHint: false, idempotentHint: true },
    },
    async (args) => {
      const ratings = Object.fromEntries(TS.filter((t) => args[t] !== undefined).map((t) => [t, args[t]!]));
      if (!Object.keys(ratings).length) return fail("Rate at least one of the Five Ts from 0 to 5.");
      const snap = fiveTsSnapshot({ audience: args.audience, ratings, notes: args.notes });
      return { content: [text(snap.text)], structuredContent: snap.structured };
    },
  );

  // ---------- Resources ----------

  server.registerResource(
    "glossary",
    "agentic-philanthropy://glossary",
    { title: "Agentic Philanthropy glossary", description: "Every term with its definition and attribution", mimeType: "application/json" },
    async (uri) => ({ contents: [{ uri: uri.href, mimeType: "application/json", text: JSON.stringify(GLOSSARY, null, 2) }] }),
  );

  // Every Markdown file in content/ becomes a resource. Drop in the APP spec or
  // field guide excerpts and they are served with no code change.
  if (existsSync(contentDir)) {
    for (const file of readdirSync(contentDir).filter((f) => f.endsWith(".md")).sort()) {
      const slug = file.replace(/\.md$/, "");
      const raw = readFileSync(contentDir + file, "utf8");
      const title = raw.match(/^#\s+(.+)$/m)?.[1] ?? slug;
      server.registerResource(
        slug,
        `agentic-philanthropy://content/${slug}`,
        { title, mimeType: "text/markdown" },
        async (uri) => ({ contents: [{ uri: uri.href, mimeType: "text/markdown", text: raw }] }),
      );
    }
  }

  // ---------- Prompts ----------

  server.registerPrompt(
    "five_ts_giving_review",
    {
      title: "Five Ts giving review for a client",
      description: "Walk a donor or client through all Five Ts of their giving, not only Treasure, and produce a short review.",
      argsSchema: { client_summary: z.string().describe("What you know about the client and their giving so far") },
    },
    ({ client_summary }) => ({
      messages: [
        {
          role: "user",
          content: text(
            `Help me run a Five Ts giving review for this client.\n\nClient: ${client_summary}\n\n` +
              "1. Use define_term for 'five-ts' so we share the framework.\n" +
              "2. Ask me, one T at a time, how the client contributes Time, Talent, Treasure, Trust and Thought today, and agree a 0 to 5 rating for each. Do not guess ratings.\n" +
              "3. Call five_ts_snapshot with audience 'individual' and the ratings.\n" +
              "4. For any organization the client funds or is considering, use lookup_nonprofit and check_eligibility.\n" +
              "5. Finish with a one-page review: where the client is strongest, two places to grow, and any eligibility flags. Keep the client's own words where you can.",
          ),
        },
      ],
    }),
  );

  server.registerPrompt(
    "draft_philanthropic_mandate",
    {
      title: "Turn a donor conversation into a Philanthropic Mandate",
      description: "Draft a Philanthropic Mandate in the donor's own words, for the donor to review and approve.",
      argsSchema: { conversation_notes: z.string().describe("Notes or a transcript from the conversation with the donor") },
    },
    ({ conversation_notes }) => ({
      messages: [
        {
          role: "user",
          content: text(
            `Draft a Philanthropic Mandate from these conversation notes.\n\nNotes:\n${conversation_notes}\n\n` +
              "Start by calling define_term for 'philanthropic-mandate' and 'human-agency-rule'. Then write the mandate with these sections, " +
              "using the donor's own words wherever the notes have them: what they want to change; who and where; what they will contribute across the Five Ts; " +
              "limits (amounts, timing, causes or organizations to avoid); what an advisor or agent may do without asking and what always needs the donor's approval; " +
              "and how they want to hear about results. Mark anything you inferred rather than heard as a question for the donor. " +
              "End with a line saying the mandate takes effect only when the donor approves it.",
          ),
        },
      ],
    }),
  );

  return server;
}

export const ABOUT = {
  name: SERVER_NAME,
  version: SERVER_VERSION,
  site: SITE_URL,
  book: BOOK_URL,
  transport: "streamable-http",
  endpoint: "/mcp",
};

// If a host runs `node dist/server.js` directly (the first prototype's start command),
// start the HTTP server anyway. Not awaited, so this module finishes loading first.
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  void import("./http.js");
}
