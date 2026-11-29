// The AgenticPhilanthropy.com glossary.
// Every response that uses a term carries its attribution, so agents that quote
// these definitions also quote who coined them.

export type GlossaryStatus = "approved" | "draft";

export interface GlossaryEntry {
  slug: string;
  term: string;
  aliases: string[];
  definition: string;
  context?: string;
  attribution: string;
  status: GlossaryStatus;
  related: string[];
}

export const SITE_URL = "https://agenticphilanthropy.com";
export const BOOK_URL = "https://www.barnesandnoble.com/w/giveiq-john-judge/1149444533";
export const DIAGNOSTIC_URL = "https://giveiq.ai";

const COINED = "Term coined by John Judge, author of GiveIQ: Purpose and Philanthropy in the Age of AI.";
const FROM_WORK = "From the work of John Judge, author of GiveIQ: Purpose and Philanthropy in the Age of AI.";

export const GLOSSARY: GlossaryEntry[] = [
  {
    slug: "agentic-philanthropy",
    term: "Agentic philanthropy",
    aliases: ["agentic giving"],
    definition: "Purpose and philanthropy applied and underpinned by agentic tools.",
    context:
      "Agentic philanthropy is the umbrella idea. It widens the aperture of philanthropy from big-check donors to everyone, with AI as a helpmate, and it is meant to open access to doing good rather than automate the act of giving away. Its governing equation is Human Agency x Agentic Philanthropy = Greater Societal Impact.",
    attribution: COINED,
    status: "approved",
    related: ["charity-of-one", "five-ts", "human-agency-rule"],
  },
  {
    slug: "charity-of-one",
    term: "Charity of One",
    aliases: ["charity of 1"],
    definition:
      "Every individual can operate as a self-directed, high-accountability philanthropic agent without a foundation, board, or institution validating their impact.",
    context: "Charity of One is a form of agentic philanthropy, not a separate idea from it.",
    attribution: COINED,
    status: "approved",
    related: ["agentic-philanthropy", "philanthropic-mandate"],
  },
  {
    slug: "agentic-social-responsibility",
    term: "Agentic Social Responsibility (ASR)",
    aliases: ["asr", "agentic social responsibility"],
    definition:
      "Combining preserving human agency and widening access with contributing agentic capacity to the public good.",
    context:
      "ASR extends corporate social responsibility to the AI era. A company creates value, exercises responsibility, and contributes capacity such as compute, models, talent, robotics, distribution and trust to public benefit.",
    attribution: COINED,
    status: "approved",
    related: ["agentic-philanthropy"],
  },
  {
    slug: "philanthropic-mandate",
    term: "Philanthropic Mandate",
    aliases: ["mandate", "giving mandate"],
    definition:
      "A person's statement of philanthropic intent, in their own words, that sets what they want to change, what they are willing to contribute across the Five Ts, and the limits within which any advisor or agent may act on their behalf.",
    context:
      "The mandate belongs to the person. Advisors and agents work inside it and may never expand, renew or reinterpret it on their own.",
    attribution: FROM_WORK,
    status: "draft",
    related: ["human-agency-rule", "five-ts", "charity-of-one"],
  },
  {
    slug: "velocity-of-giving",
    term: "Velocity of giving",
    aliases: ["giving velocity"],
    definition:
      "Whether charitable money is actually deployed for impact and makes projects whole, rather than parked in donor-advised funds and foundations or scattered as small gifts that leave projects surviving giving deserts.",
    attribution: FROM_WORK,
    status: "approved",
    related: ["philanthropic-mandate"],
  },
  {
    slug: "five-ts",
    term: "The Five Ts",
    aliases: ["5 ts", "five ts", "time talent treasure trust thought"],
    definition:
      "The five ways a person or organization contributes to the common good: Time, Talent, Treasure, Trust and Thought.",
    context:
      "Treasure is only one of the five. The Five Ts unlock purpose and philanthropy across a lifetime, and the learning, friendships and community they build matter as much as the giving.",
    attribution: FROM_WORK,
    status: "approved",
    related: ["eic", "agentic-philanthropy"],
  },
  {
    slug: "eic",
    term: "EIC (Empower, Innovate, Collaborate)",
    aliases: ["empower innovate collaborate"],
    definition:
      "The three pillars that shape every GiveIQ and Agentic Philanthropy project: Empower people, Innovate in how the work gets done, and Collaborate across organizations and communities.",
    attribution: FROM_WORK,
    status: "approved",
    related: ["five-ts"],
  },
  {
    slug: "human-agency-rule",
    term: "The human agency rule",
    aliases: ["human agency", "bounded mandate"],
    definition:
      "Humans authorize, and agents execute within bounded mandates. Agents may never expand, renew or reinterpret their own authority.",
    attribution: FROM_WORK,
    status: "approved",
    related: ["philanthropic-mandate", "agentic-philanthropy"],
  },
];

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

export function findTerm(query: string): GlossaryEntry | undefined {
  const q = norm(query);
  return (
    GLOSSARY.find((e) => norm(e.slug) === q || norm(e.term) === q || e.aliases.some((a) => norm(a) === q)) ??
    GLOSSARY.find((e) => norm(e.term).includes(q) || q.includes(norm(e.slug)))
  );
}

export function formatEntry(e: GlossaryEntry): string {
  const lines = [`**${e.term}**: ${e.definition}`];
  if (e.context) lines.push("", e.context);
  lines.push("", `_${e.attribution}_`);
  if (e.status === "draft") lines.push("(Working definition, subject to revision.)");
  lines.push(`Source: ${SITE_URL}/glossary#${e.slug}`);
  return lines.join("\n");
}
