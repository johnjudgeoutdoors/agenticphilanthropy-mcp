// SAMPLE DATA ONLY.
// Every organization and opportunity below is fictional and exists so the server
// builds and its tools can be tested. None of it describes a real organization,
// and nothing here is verified. Replace it with approved records before launch.

import type { FiveT } from "./five_ts.js";

export interface Organization {
  id: string;
  name: string;
  mission: string;
  causes: string[];
  location?: string;
  website?: string;
  fiveTsAccepted: FiveT[];
  trustSignals: {
    verified: boolean;
    verificationSource: string | null;
    lastReviewed: string | null;
  };
  sample: boolean;
}

export interface Opportunity {
  id: string;
  organizationId: string;
  title: string;
  description: string;
  cause: string;
  location: string;
  fiveTsNeeded: FiveT[];
  sample: boolean;
}

const UNVERIFIED = { verified: false, verificationSource: null, lastReviewed: null };

export const ORGANIZATIONS: Organization[] = [
  {
    id: "org_parks_example",
    name: "Sample Harbor Parks Conservancy",
    mission: "Fictional example: cares for neighborhood parks and waterfront trails.",
    causes: ["parks", "conservation"],
    location: "Boston, MA",
    fiveTsAccepted: ["Time", "Talent", "Treasure", "Trust", "Thought"],
    trustSignals: UNVERIFIED,
    sample: true
  },
  {
    id: "org_youth_example",
    name: "Sample Youth Outdoors Club",
    mission: "Fictional example: gets young people outside through weekend programs.",
    causes: ["youth", "education"],
    location: "Boston, MA",
    fiveTsAccepted: ["Time", "Talent", "Treasure"],
    trustSignals: UNVERIFIED,
    sample: true
  },
  {
    id: "org_health_example",
    name: "Sample Community Health Network",
    mission: "Fictional example: connects neighbors with free health screenings.",
    causes: ["health"],
    location: "Worcester, MA",
    fiveTsAccepted: ["Time", "Treasure", "Trust", "Thought"],
    trustSignals: UNVERIFIED,
    sample: true
  }
];

export const OPPORTUNITIES: Opportunity[] = [
  {
    id: "opp_trail_day",
    organizationId: "org_parks_example",
    title: "Saturday trail cleanup",
    description: "Fictional example: a three-hour volunteer shift clearing a waterfront trail.",
    cause: "parks",
    location: "Boston, MA",
    fiveTsNeeded: ["Time"],
    sample: true
  },
  {
    id: "opp_mapping",
    organizationId: "org_parks_example",
    title: "Volunteer GIS mapping",
    description: "Fictional example: map trail conditions using mapping skills.",
    cause: "conservation",
    location: "Remote",
    fiveTsNeeded: ["Talent", "Thought"],
    sample: true
  },
  {
    id: "opp_gear_fund",
    organizationId: "org_youth_example",
    title: "Outdoor gear fund",
    description: "Fictional example: a gift that buys gear for first-time campers.",
    cause: "youth",
    location: "Boston, MA",
    fiveTsNeeded: ["Treasure"],
    sample: true
  },
  {
    id: "opp_intro_partners",
    organizationId: "org_health_example",
    title: "Introduce a clinic partner",
    description: "Fictional example: make a warm introduction to a local clinic.",
    cause: "health",
    location: "Worcester, MA",
    fiveTsNeeded: ["Trust"],
    sample: true
  }
];
