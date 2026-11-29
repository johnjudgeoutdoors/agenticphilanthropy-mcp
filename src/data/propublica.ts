// ProPublica Nonprofit Explorer API (IRS data). No key required.
// Check ProPublica's terms of use before commercial use: https://projects.propublica.org/nonprofits/api

const BASE = process.env.PROPUBLICA_API_BASE ?? "https://projects.propublica.org/nonprofits/api/v2";

export interface OrgSummary {
  ein: string;
  name: string;
  city?: string;
  state?: string;
  nteeCode?: string;
  subsection?: string; // e.g. "501(c)(3)"
  rulingDate?: string;
  filings: { year: number; revenue?: number; expenses?: number; assets?: number; pdfUrl?: string }[];
  profileUrl: string;
}

export interface SearchHit {
  ein: string;
  name: string;
  city?: string;
  state?: string;
  nteeCode?: string;
}

export const normalizeEin = (ein: string | number) => String(ein).replace(/\D/g, "").padStart(9, "0");
export const formatEin = (ein: string) => `${ein.slice(0, 2)}-${ein.slice(2)}`;

async function getJson(url: string): Promise<any> {
  const res = await fetch(url, { headers: { "user-agent": "agentic-philanthropy-mcp/0.1 (+https://agenticphilanthropy.com)" } });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Nonprofit data source returned HTTP ${res.status}`);
  return res.json();
}

export async function getOrganization(einInput: string): Promise<OrgSummary | null> {
  const ein = normalizeEin(einInput);
  const data = await getJson(`${BASE}/organizations/${ein}.json`);
  if (!data?.organization) return null;
  const o = data.organization;
  const filings = (data.filings_with_data ?? [])
    .slice(0, 3)
    .map((f: any) => ({
      year: Number(f.tax_prd_yr),
      revenue: num(f.totrevenue),
      expenses: num(f.totfuncexpns),
      assets: num(f.totassetsend),
      pdfUrl: f.pdf_url ?? undefined,
    }));
  return {
    ein,
    name: o.name,
    city: o.city ?? undefined,
    state: o.state ?? undefined,
    nteeCode: o.ntee_code ?? undefined,
    subsection: o.subsection_code != null ? `501(c)(${o.subsection_code})` : undefined,
    rulingDate: o.ruling_date ?? undefined,
    filings,
    profileUrl: `https://projects.propublica.org/nonprofits/organizations/${Number(ein)}`,
  };
}

export async function searchOrganizations(name: string, state?: string): Promise<SearchHit[]> {
  const params = new URLSearchParams({ q: name });
  if (state) params.set("state[id]", state.toUpperCase());
  const data = await getJson(`${BASE}/search.json?${params}`);
  return (data?.organizations ?? []).slice(0, 10).map((o: any) => ({
    ein: normalizeEin(o.ein),
    name: o.name,
    city: o.city ?? undefined,
    state: o.state ?? undefined,
    nteeCode: o.ntee_code ?? undefined,
  }));
}

function num(v: unknown): number | undefined {
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}
