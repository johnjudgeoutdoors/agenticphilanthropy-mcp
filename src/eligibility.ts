// Grant eligibility screen, shared by check_eligibility and ai_visibility_check.

import { getOrganization, normalizeEin, type OrgSummary } from "./data/propublica.js";
import { pub78Lookup, revocationLookup, irsDataAvailable } from "./data/irs.js";

export type Verdict = "likely_eligible" | "review_needed" | "not_eligible";

export interface EligibilityResult {
  ein: string;
  org: OrgSummary | null;
  verdict: Verdict;
  reasons: string[];
  checked: { subsection: boolean; pub78: boolean; revocation: boolean };
}

export const VERDICT_LABEL: Record<Verdict, string> = {
  likely_eligible: "Likely eligible",
  review_needed: "Review needed",
  not_eligible: "Not eligible",
};

export async function screenEligibility(einInput: string): Promise<EligibilityResult> {
  const ein = normalizeEin(einInput);
  const reasons: string[] = [];
  let org: OrgSummary | null = null;
  try {
    org = await getOrganization(ein);
  } catch (err) {
    reasons.push(`Organization profile unavailable (${(err as Error).message}).`);
  }
  const [pub78, revocation] = await Promise.all([pub78Lookup(ein), revocationLookup(ein)]);
  const is501c3 = org?.subsection === "501(c)(3)";

  let verdict: Verdict;
  if (revocation && !revocation.reinstatementDate) {
    verdict = "not_eligible";
    reasons.push(
      `Tax-exempt status was automatically revoked${revocation.revocationDate ? ` on ${revocation.revocationDate}` : ""} and no reinstatement is recorded.`,
    );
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

  return { ein, org, verdict, reasons, checked: { subsection: Boolean(org), ...irsDataAvailable() } };
}
