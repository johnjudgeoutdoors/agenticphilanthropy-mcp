export const FIVE_TS = ["Time", "Talent", "Treasure", "Trust", "Thought"] as const;
export type FiveT = (typeof FIVE_TS)[number];

export type FiveTContribution = {
  type: FiveT;
  value: string;
  unit?: string;
  verified?: boolean;
  source?: string;
};

export type OrganizationProfile = {
  id: string;
  name: string;
  mission: string;
  website: string;
  ein?: string;
  location?: string;
  causes: string[];
  fiveTs: FiveTContribution[];
  trustSignals: string[];
  lastVerified: string;
};
