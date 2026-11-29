// The Five Ts of agentic philanthropy.
// Definitions match the canonical copy in the GiveIQ app (give-spark-link: src/lib/giveiq-product.ts).
// Keep the two in sync until both read from one shared source.

export const FIVE_TS = ["Time", "Talent", "Treasure", "Trust", "Thought"] as const;

export type FiveT = (typeof FIVE_TS)[number];

export const FIVE_T_DEFINITIONS: Record<FiveT, string> = {
  Time: "Hours, presence, service, participation.",
  Talent: "Skills, expertise, professional capability.",
  Treasure: "Financial resources, gifts, grants, sponsorships.",
  Trust: "Relationships, credibility, introductions, advocacy, reputation.",
  Thought: "Ideas, judgment, wisdom, creativity, strategy, research, and discernment."
};
