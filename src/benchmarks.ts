// Sector benchmarks used by brand_health_check, each with its source.
// Update these when a new report comes out, and keep the source line with the number.

export interface Benchmark {
  value: number | null;
  label: string;
  source: string;
  note?: string;
}

export const BENCHMARKS = {
  donorRetention: {
    value: 43.3,
    label: "Overall donor retention, US nonprofits, full year 2025",
    source: "Fundraising Effectiveness Project, Q4 2025 report (AFP Foundation for Philanthropy and GivingTuesday), April 2026. https://fepreports.org",
    note: "First-time donors are retained at a far lower rate than repeat donors; the report calls turning a first gift into a second the pipeline's biggest unsolved problem.",
  },
  volunteerReturn: {
    value: null,
    label: "Volunteer return rate",
    source: "No current national benchmark. The most recent national figure found, from the federal Volunteering in America series, is for 2009 (64.5%), which is too old to rely on.",
  },
} satisfies Record<string, Benchmark>;

// Where research gives no benchmark, scores use these working thresholds.
// They are GiveIQ's judgment, not sector data, and the tool says so.
export const WORKING_THRESHOLDS = {
  recurringDonorPct: { strong: 20, fair: 10 },
  volunteerReturnPct: { strong: 65, fair: 50 },
  followUpDays: { strong: 2, fair: 7 },
};
