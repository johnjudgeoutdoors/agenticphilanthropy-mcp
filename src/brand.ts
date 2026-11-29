// Brand health check for nonprofits: Identity, Trust, Persona, Loyalty.
// Identity and Trust are checked from the outside (website + IRS records).
// Persona and Loyalty come from the organization's own answers, entered as
// totals and percentages only, so no donor or volunteer records reach this server.

import { visibilityCheck, getHomePage, visibleText, tokens } from "./visibility.js";
import { BENCHMARKS, WORKING_THRESHOLDS } from "./benchmarks.js";
import { DIAGNOSTIC_URL } from "./glossary.js";
import { TS, type T } from "./fiveTs.js";

export type Pillar = "identity" | "trust" | "persona" | "loyalty";
export const PILLARS: Pillar[] = ["identity", "trust", "persona", "loyalty"];
const PILLAR_LABEL: Record<Pillar, string> = { identity: "Identity", trust: "Trust", persona: "Persona", loyalty: "Loyalty and retention" };

export interface BrandInput {
  url: string;
  ein?: string;
  supporterGroups?: string[];
  voiceWords?: string[];
  donorRetentionPct?: number;
  recurringDonorPct?: number;
  volunteerReturnPct?: number;
  followUpDays?: number;
  returningTs?: T[];
}

interface Signal {
  label: string;
  score: number | null; // 0 to 1, null when not applicable
  detail: string;
}

interface PillarResult {
  pillar: Pillar;
  score: number | null; // 0 to 100
  source: "website and IRS records" | "the organization's answers";
  signals: Signal[];
}

const MOVES: Record<Pillar, { empower: string; innovate: string; collaborate: string }> = {
  identity: {
    empower: "Give every staff and board member the same two-sentence description of who you are, and use it everywhere for 90 days.",
    innovate: "Add schema.org NGO markup and an llms.txt, so AI assistants describe you the way you describe yourself.",
    collaborate: "Ask three partners to update how they describe and link to you, using your two-sentence description.",
  },
  trust: {
    empower: "Make one staff or board member responsible for one outcome story a month, with a number and, with permission, a name.",
    innovate: "Publish a plain-language impact page linked from the home page, with your latest annual report and 990.",
    collaborate: "Share one result with a partner organization and have both of you publish it.",
  },
  persona: {
    empower: "Interview five supporters from each of your main groups about why they give, and share what you hear with staff.",
    innovate: "Draft persona cards with the persona_card prompt, then test one home page message for each group.",
    collaborate: "Invite one supporter from each group to review your next campaign before it launches.",
  },
  loyalty: {
    empower: "Make sure every first-time supporter gets a personal thank-you within 48 hours, from staff or a board member.",
    innovate: "Build a second-gift path: a welcome series that invites new donors back with Time, Talent or Trust, not only money.",
    collaborate: "Pair returning volunteers with new ones, so loyal supporters bring others in and stay longer themselves.",
  },
};

const avg = (xs: (number | null)[]) => {
  const v = xs.filter((x): x is number => x !== null);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
};
const pct = (x: number | null) => (x === null ? null : Math.round(x * 100));
const tiered = (value: number, strong: number, fair: number, lowerIsBetter = false) =>
  lowerIsBetter ? (value <= strong ? 1 : value <= fair ? 0.6 : 0.25) : value >= strong ? 1 : value >= fair ? 0.6 : 0.25;

const IMPACT_LINK = /impact|annual[- ]?report|our[- ]results|outcomes|financials|transparency|\b990\b|accountability/i;

export async function brandHealthCheck(input: BrandInput) {
  const vis = await visibilityCheck({ url: input.url, ein: input.ein });
  const home = await getHomePage(input.url);
  const html = home.body;
  const siteText = visibleText(html);
  const siteTokens = new Set(tokens(siteText));
  const byId = Object.fromEntries(vis.checks.map((c) => [c.id, c]));
  const asScore = (id: string) => (byId[id] ? (byId[id].pass === null ? null : byId[id].pass ? 1 : 0) : null);

  // ---------- Identity ----------
  const identity: PillarResult = {
    pillar: "identity",
    source: "website and IRS records",
    signals: [
      { label: "Structured data names the organization", score: asScore("structured_data"), detail: byId.structured_data.detail },
      { label: "Clear page description", score: asScore("description"), detail: byId.description.detail },
      ...(byId.irs_name_match ? [{ label: "Name matches IRS records", score: asScore("irs_name_match"), detail: byId.irs_name_match.detail }] : []),
    ],
    score: null,
  };

  // ---------- Trust ----------
  const verdict = vis.eligibility?.verdict;
  const impactLinked = [...html.matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)].some(
    (m) => IMPACT_LINK.test(m[1]) || IMPACT_LINK.test(visibleText(m[2])),
  );
  const trust: PillarResult = {
    pillar: "trust",
    source: "website and IRS records",
    signals: [
      {
        label: "Secure site (HTTPS)",
        score: home.url.startsWith("https://") ? 1 : 0,
        detail: home.url.startsWith("https://") ? "The site is served over HTTPS." : "The site is not served over HTTPS, which browsers flag as not secure.",
      },
      {
        label: "Impact or annual report linked from the home page",
        score: impactLinked ? 1 : 0,
        detail: impactLinked ? "Found a link to impact, results, an annual report or financials." : "No link to impact, results, an annual report or financials on the home page.",
      },
      ...(byId.ein_published ? [{ label: "EIN published", score: asScore("ein_published"), detail: byId.ein_published.detail }] : []),
      ...(verdict
        ? [
            {
              label: "Good standing with the IRS",
              score: verdict === "likely_eligible" ? 1 : verdict === "review_needed" ? 0.5 : 0,
              detail: vis.eligibility!.reasons[0] ?? verdict,
            },
          ]
        : []),
    ],
    score: null,
  };

  // ---------- Persona ----------
  const groups = (input.supporterGroups ?? []).map((g) => g.trim()).filter(Boolean);
  const voice = (input.voiceWords ?? []).map((w) => w.trim()).filter(Boolean);
  const groupsOnSite = groups.filter((g) => tokens(g).some((t) => t.length > 3 && (siteTokens.has(t) || siteTokens.has(t.replace(/s$/, "")) || siteTokens.has(`${t}s`))));
  const persona: PillarResult = {
    pillar: "persona",
    source: "the organization's answers",
    signals:
      groups.length || voice.length
        ? [
            {
              label: "Main supporter groups named",
              score: groups.length ? 1 : 0,
              detail: groups.length ? groups.join(", ") : "No supporter groups named yet.",
            },
            {
              label: "Home page speaks to those groups",
              score: groups.length ? groupsOnSite.length / groups.length : null,
              detail: groups.length
                ? groupsOnSite.length === groups.length
                  ? "The home page mentions every group."
                  : `The home page does not mention: ${groups.filter((g) => !groupsOnSite.includes(g)).join(", ")}.`
                : "Name supporter groups to check this.",
            },
            {
              label: "Voice described",
              score: voice.length ? 1 : 0,
              detail: voice.length ? `In three words: ${voice.slice(0, 3).join(", ")}.` : "No voice words given yet.",
            },
          ]
        : [],
    score: null,
  };

  // ---------- Loyalty ----------
  const loyaltySignals: Signal[] = [];
  const b = BENCHMARKS.donorRetention;
  if (input.donorRetentionPct !== undefined) {
    const r = input.donorRetentionPct;
    loyaltySignals.push({
      label: "Donor retention",
      score: r >= b.value * 1.15 ? 1 : r >= b.value ? 0.75 : r >= b.value * 0.7 ? 0.5 : 0.25,
      detail: `${r}% against a sector figure of ${b.value}% (${b.label}).`,
    });
  }
  if (input.recurringDonorPct !== undefined) {
    const t = WORKING_THRESHOLDS.recurringDonorPct;
    loyaltySignals.push({ label: "Recurring donors", score: tiered(input.recurringDonorPct, t.strong, t.fair), detail: `${input.recurringDonorPct}% of donors give on a recurring schedule.` });
  }
  if (input.volunteerReturnPct !== undefined) {
    const t = WORKING_THRESHOLDS.volunteerReturnPct;
    loyaltySignals.push({ label: "Returning volunteers", score: tiered(input.volunteerReturnPct, t.strong, t.fair), detail: `${input.volunteerReturnPct}% of last year's volunteers came back.` });
  }
  if (input.followUpDays !== undefined) {
    const t = WORKING_THRESHOLDS.followUpDays;
    loyaltySignals.push({
      label: "Follow-through speed",
      score: tiered(input.followUpDays, t.strong, t.fair, true),
      detail: `A new supporter hears back in about ${input.followUpDays} day${input.followUpDays === 1 ? "" : "s"}.`,
    });
  }
  if (input.returningTs) {
    const back = TS.filter((t) => input.returningTs!.includes(t));
    loyaltySignals.push({
      label: "Supporters return across the Five Ts",
      score: back.length / 5,
      detail: back.length ? `Supporters come back with ${back.map((t) => t[0].toUpperCase() + t.slice(1)).join(", ")}.` : "Supporters do not yet come back with any of the Five Ts.",
    });
  }
  const loyalty: PillarResult = { pillar: "loyalty", source: "the organization's answers", signals: loyaltySignals, score: null };

  const pillars = [identity, trust, persona, loyalty];
  for (const p of pillars) p.score = pct(avg(p.signals.map((s) => s.score)));
  const scored = pillars.filter((p) => p.score !== null);
  const overall = pct(avg(scored.map((p) => p.score! / 100)));
  const sorted = [...scored].sort((a, b) => a.score! - b.score!);
  const weakest = sorted[0]?.pillar;
  const next = sorted[1]?.pillar;
  const unscored = pillars.filter((p) => p.score === null).map((p) => p.pillar);
  const moves = weakest
    ? { empower: MOVES[weakest].empower, innovate: MOVES[weakest].innovate, collaborate: MOVES[weakest].collaborate }
    : undefined;

  // ---------- Text ----------
  const bar = (n: number | null) => (n === null ? "not scored" : `${n}/100`);
  const lines = [`# Brand health: ${vis.name}`, `${overall === null ? "" : `Overall ${overall}/100 · `}${vis.url}`, ""];
  for (const p of pillars) {
    lines.push(`## ${PILLAR_LABEL[p.pillar]}: ${bar(p.score)}`, `_From ${p.source}._`);
    if (!p.signals.length) {
      lines.push(
        p.pillar === "persona"
          ? "Add your main supporter groups and your voice in three words to score this."
          : "Add donor retention, recurring donors, returning volunteers, follow-up time, and which Ts supporters return with to score this.",
      );
    }
    for (const s of p.signals) lines.push(`${s.score === null ? "–" : s.score >= 0.75 ? "✓" : s.score >= 0.5 ? "◐" : "✗"} **${s.label}**: ${s.detail}`);
    lines.push("");
  }
  if (weakest && moves) {
    lines.push(`## Your next 90 days: ${PILLAR_LABEL[weakest]}`);
    lines.push(`- **Empower:** ${moves.empower}`, `- **Innovate:** ${moves.innovate}`, `- **Collaborate:** ${moves.collaborate}`);
    if (next) lines.push("", `After that, work on ${PILLAR_LABEL[next]}.`);
    lines.push("");
  }
  const thresholdsUsed = loyaltySignals.some((s) => s.label !== "Donor retention" && s.label !== "Supporters return across the Five Ts");
  lines.push("Sources and method:");
  if (input.donorRetentionPct !== undefined) lines.push(`- Donor retention benchmark: ${b.source}`);
  if (input.volunteerReturnPct !== undefined) lines.push(`- Volunteers: ${BENCHMARKS.volunteerReturn.source}`);
  if (thresholdsUsed) lines.push("- Recurring donors, returning volunteers and follow-up time are scored against GiveIQ working thresholds, not sector data.");
  lines.push("- Identity and Trust come from the home page and IRS records; Persona and Loyalty come from your answers.");
  lines.push("", `For the full GiveIQ review across all Five Ts: ${DIAGNOSTIC_URL}`);

  return {
    text: lines.join("\n"),
    structured: {
      name: vis.name,
      url: vis.url,
      overall,
      pillars: pillars.map(({ pillar, score, source, signals }) => ({ pillar, score, source, signals })),
      weakest: weakest ?? null,
      unscored,
      ninetyDayMoves: moves ?? null,
      benchmarks: { donorRetention: b, volunteerReturn: BENCHMARKS.volunteerReturn },
      diagnosticUrl: DIAGNOSTIC_URL,
    },
  };
}
