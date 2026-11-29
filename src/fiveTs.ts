// Five Ts snapshot: a short, deterministic profile. It is a teaser for the full
// GiveIQ diagnostic, not a substitute for it.

import { DIAGNOSTIC_URL } from "./glossary.js";

export const TS = ["time", "talent", "treasure", "trust", "thought"] as const;
export type T = (typeof TS)[number];
export type Audience = "individual" | "organization";

const LABEL: Record<T, string> = {
  time: "Time",
  talent: "Talent",
  treasure: "Treasure",
  trust: "Trust",
  thought: "Thought",
};

const MEANING: Record<Audience, Record<T, string>> = {
  individual: {
    time: "hours given to a cause, in person or online",
    talent: "skills and expertise offered to a mission",
    treasure: "money, gifts and donor-advised fund grants",
    trust: "reputation, relationships and introductions lent to a cause",
    thought: "ideas, advice, advocacy and strategic insight",
  },
  organization: {
    time: "how well the organization invites and uses volunteer and staff time",
    talent: "how well it recruits and deploys skilled volunteers, board members and partners",
    treasure: "the health and diversity of its revenue",
    trust: "its credibility with donors, partners, community and the public",
    thought: "how it gathers ideas and shares what it learns",
  },
};

const NEXT_STEP: Record<Audience, Record<T, string>> = {
  individual: {
    time: "Pick one recurring commitment of a few hours a month to a cause already on your list.",
    talent: "Name the one professional skill you could offer a nonprofit for a defined project.",
    treasure: "Look at what is sitting idle in a DAF or savings set aside for giving, and fund one project fully.",
    trust: "Make one introduction this quarter between a cause you care about and someone who can help it.",
    thought: "Offer an hour of advice to a nonprofit leader working on something you know well.",
  },
  organization: {
    time: "Design one volunteer role that can be done in under two hours and promote it widely.",
    talent: "List three skills your board lacks and ask your network for them by name.",
    treasure: "Identify one donor-advised fund holder in your community and invite a whole-project gift.",
    trust: "Publish one clear outcome report this quarter that a donor could forward to a friend.",
    thought: "Start a short, regular practice of asking supporters for ideas and showing what you did with them.",
  },
};

export interface SnapshotInput {
  audience: Audience;
  ratings: Partial<Record<T, number>>; // 0 to 5
  notes?: string;
}

export function fiveTsSnapshot(input: SnapshotInput) {
  const rated = TS.filter((t) => typeof input.ratings[t] === "number");
  const unrated = TS.filter((t) => !rated.includes(t));
  const sorted = [...rated].sort((a, b) => (input.ratings[b] ?? 0) - (input.ratings[a] ?? 0));
  const max = sorted.length ? input.ratings[sorted[0]]! : 0;
  const strongest = sorted.filter((t) => input.ratings[t] === max && max > 0);
  const growth = sorted.filter((t) => (input.ratings[t] ?? 0) <= 2).reverse();
  const total = rated.reduce((s, t) => s + (input.ratings[t] ?? 0), 0);

  const lines: string[] = [];
  lines.push(`# Five Ts snapshot (${input.audience})`, "");
  for (const t of TS) {
    const r = input.ratings[t];
    lines.push(`- **${LABEL[t]}** (${MEANING[input.audience][t]}): ${r === undefined ? "not rated" : `${r}/5`}`);
  }
  lines.push("");
  if (strongest.length) lines.push(`Strongest: ${strongest.map((t) => LABEL[t]).join(", ")}.`);
  if (rated.includes("treasure") && strongest.length === 1 && strongest[0] === "treasure") {
    lines.push(
      "Treasure leads this profile. Most of the untapped capacity usually sits in the other four Ts, which also tend to deepen the relationship with a cause.",
    );
  }
  if (growth.length) {
    lines.push("", "## Two places to start");
    for (const t of growth.slice(0, 2)) lines.push(`- **${LABEL[t]}**: ${NEXT_STEP[input.audience][t]}`);
  }
  if (unrated.length) lines.push("", `Not yet rated: ${unrated.map((t) => LABEL[t]).join(", ")}.`);
  lines.push(
    "",
    `This is a quick snapshot. The full GiveIQ diagnostic maps the highest and best use of all Five Ts and turns it into a 90-day plan: ${DIAGNOSTIC_URL}`,
  );

  return {
    text: lines.join("\n"),
    structured: {
      audience: input.audience,
      ratings: input.ratings,
      total,
      maxPossible: rated.length * 5,
      strongest,
      growthAreas: growth.slice(0, 2),
      unrated,
      diagnosticUrl: DIAGNOSTIC_URL,
    },
  };
}
