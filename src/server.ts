import { readdirSync, readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { GLOSSARY, findTerm, formatEntry, SITE_URL, BOOK_URL } from "./glossary.js";
import { getOrganization, searchOrganizations, normalizeEin, formatEin } from "./data/propublica.js";
import { screenEligibility, VERDICT_LABEL } from "./eligibility.js";
import { visibilityCheck } from "./visibility.js";
import { brandHealthCheck } from "./brand.js";
import { fiveTsSnapshot, TS } from "./fiveTs.js";

export const SERVER_NAME = "agentic-philanthropy";
export const SERVER_VERSION = "0.3.0";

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
      if (einInput.replace(/\D/g, "").length !== 9) return fail("An EIN has nine digits.");
      const r = await screenEligibility(einInput);
      const body = [
        `# ${VERDICT_LABEL[r.verdict]}: ${r.org?.name ?? "EIN " + formatEin(r.ein)}`,
        ...r.reasons.map((x) => `- ${x}`),
        "",
        "Confirm in the IRS Tax Exempt Organization Search before making a grant: https://apps.irs.gov/app/eos/",
        "This is a first screen, not legal or tax advice.",
      ].join("\n");
      return {
        content: [text(body)],
        structuredContent: { ein: r.ein, name: r.org?.name ?? null, verdict: r.verdict, reasons: r.reasons, checked: r.checked },
      };
    },
  );

  server.registerTool(
    "ai_visibility_check",
    {
      title: "AI visibility check for a nonprofit",
      description:
        "Check whether AI agents can find, read and trust a nonprofit's website: schema.org structured data, plain-text readability, page description, a followable donate link, llms.txt, robots.txt rules for AI assistants, and, with an EIN, whether the site matches IRS records. Returns a score, the top fixes, and ready-to-paste code for them. Reads the home page and three standard files only.",
      inputSchema: {
        url: z.string().min(3).describe("The nonprofit's website, for example landtrust.org"),
        ein: z.string().optional().describe("Optional EIN, to compare the site with IRS records and screen grant eligibility"),
      },
      annotations: { readOnlyHint: true, openWorldHint: true, idempotentHint: true },
    },
    async ({ url, ein }) => {
      if (ein && ein.replace(/\D/g, "").length !== 9) return fail("An EIN has nine digits.");
      try {
        const r = await visibilityCheck({ url, ein });
        const { text: body, ...structured } = r;
        return { content: [text(body)], structuredContent: structured as unknown as Record<string, unknown> };
      } catch (err) {
        return fail(`Could not check ${url}: ${(err as Error).message}`);
      }
    },
  );

  const pctField = (d: string) => z.number().min(0).max(100).optional().describe(d);
  server.registerTool(
    "brand_health_check",
    {
      title: "Brand health check for a nonprofit",
      description:
        "Score a nonprofit's brand on four pillars: Identity and Trust (checked from its website and IRS records) and Persona and Loyalty (from the organization's own answers). Returns a score for each pillar, the weakest one, and three 90-day moves (Empower, Innovate, Collaborate). Ask the organization for the Persona and Loyalty answers rather than guessing; leave out what they do not know. Enter totals and percentages only, never names or donor records.",
      inputSchema: {
        url: z.string().min(3).describe("The nonprofit's website"),
        ein: z.string().optional().describe("Optional EIN, to add IRS checks to Identity and Trust"),
        supporter_groups: z.array(z.string()).max(6).optional().describe("Main supporter groups, for example 'young families', 'retired volunteers', 'local businesses'"),
        voice_words: z.array(z.string()).max(3).optional().describe("The organization's voice in up to three words"),
        donor_retention_pct: pctField("Share of last year's donors who gave again this year, 0 to 100"),
        recurring_donor_pct: pctField("Share of donors who give on a recurring schedule, 0 to 100"),
        volunteer_return_pct: pctField("Share of last year's volunteers who came back, 0 to 100"),
        follow_up_days: z.number().min(0).max(365).optional().describe("Typical days before a new supporter hears back personally"),
        returning_ts: z.array(z.enum(["time", "talent", "treasure", "trust", "thought"])).optional().describe("Which of the Five Ts supporters come back with"),
      },
      annotations: { readOnlyHint: true, openWorldHint: true, idempotentHint: true },
    },
    async (a) => {
      if (a.ein && a.ein.replace(/\D/g, "").length !== 9) return fail("An EIN has nine digits.");
      try {
        const r = await brandHealthCheck({
          url: a.url,
          ein: a.ein,
          supporterGroups: a.supporter_groups,
          voiceWords: a.voice_words,
          donorRetentionPct: a.donor_retention_pct,
          recurringDonorPct: a.recurring_donor_pct,
          volunteerReturnPct: a.volunteer_return_pct,
          followUpDays: a.follow_up_days,
          returningTs: a.returning_ts,
        });
        return { content: [text(r.text)], structuredContent: r.structured as unknown as Record<string, unknown> };
      } catch (err) {
        return fail(`Could not check ${a.url}: ${(err as Error).message}`);
      }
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

  server.registerPrompt(
    "persona_card",
    {
      title: "Draft supporter persona cards",
      description: "Draft one-page persona cards for a nonprofit's main supporter groups, for staff to edit. Persona is one of the four brand pillars.",
      argsSchema: {
        organization: z.string().describe("What the organization does and where"),
        supporter_groups: z.string().optional().describe("Main supporter groups, comma separated, if known"),
      },
    },
    ({ organization, supporter_groups }) => ({
      messages: [
        {
          role: "user",
          content: text(
            `Draft supporter persona cards for this organization.\n\nOrganization: ${organization}\nSupporter groups: ${supporter_groups ?? "not given; ask me for two to four groups before drafting"}\n\n` +
              "For each group, write one card with: who they are in a sentence; what they care about; how they contribute across the Five Ts (Time, Talent, Treasure, Trust, Thought); what would make them come back; the words and channels that reach them; and one message the home page could use for them. " +
              "Call define_term for 'five-ts' first. Describe groups, never real individuals, and do not invent statistics. " +
              "Mark anything you assumed as a question for staff, and end with a line saying these cards are drafts for the team to test with real supporters.",
          ),
        },
      ],
    }),
  );

  server.registerPrompt(
    "retention_plan",
    {
      title: "Draft a Five Ts follow-through plan",
      description: "Draft a 90-day follow-through cadence that brings supporters back across all Five Ts, not only as repeat donors. Loyalty is one of the four brand pillars.",
      argsSchema: {
        organization: z.string().describe("What the organization does and where"),
        current_practice: z.string().optional().describe("How the organization thanks and follows up with supporters today"),
      },
    },
    ({ organization, current_practice }) => ({
      messages: [
        {
          role: "user",
          content: text(
            `Draft a 90-day follow-through plan for this organization.\n\nOrganization: ${organization}\nToday: ${current_practice ?? "not described; ask me before drafting"}\n\n` +
              "Build it in three stages: immediate follow-through (within 48 hours of any first contribution), consistent feedback (what supporters hear while a project runs), and follow-up after a project ends. " +
              "Cover all Five Ts: invite donors back with Time, Talent, Trust or Thought, and invite volunteers to give again in other ways. Give the second contribution special attention, since first-time supporters are the least likely to return. " +
              "For each step say who sends it, by when, and through which channel. Do not send or schedule anything; end with a line saying the plan takes effect only when staff approve it.",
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
