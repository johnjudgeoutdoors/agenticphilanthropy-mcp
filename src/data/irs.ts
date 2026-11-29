// Optional IRS bulk data: Publication 78 and the automatic revocation list.
// Download with `npm run fetch-irs` (see scripts/fetch-irs-data.sh). When the files
// are absent, check_eligibility falls back to the 501(c) subsection alone and says so.

import { createReadStream, existsSync } from "node:fs";
import { createInterface } from "node:readline";
import path from "node:path";

const DATA_DIR = process.env.IRS_DATA_DIR ?? path.resolve("data");
const PUB78_FILE = path.join(DATA_DIR, "pub78.txt");
const REVOCATION_FILE = path.join(DATA_DIR, "revocation.txt");

export interface Revocation {
  revocationDate?: string;
  reinstatementDate?: string;
}

let pub78: Map<string, string> | null = null; // EIN -> deductibility codes
let revocations: Map<string, Revocation> | null = null;
let loading: Promise<void> | null = null;

export function irsDataAvailable(): { pub78: boolean; revocation: boolean } {
  return { pub78: existsSync(PUB78_FILE), revocation: existsSync(REVOCATION_FILE) };
}

async function readPipeFile(file: string, onRow: (cols: string[]) => void) {
  const rl = createInterface({ input: createReadStream(file), crlfDelay: Infinity });
  for await (const line of rl) {
    if (!line.trim()) continue;
    const cols = line.split("|").map((c) => c.trim());
    if (!/^\d{9}$/.test(cols[0] ?? "")) continue; // skip headers and malformed rows
    onRow(cols);
  }
}

export async function loadIrsData(): Promise<void> {
  if (loading) return loading;
  loading = (async () => {
    const avail = irsDataAvailable();
    if (avail.pub78) {
      const m = new Map<string, string>();
      // EIN | Legal Name | City | State | Country | Deductibility codes
      await readPipeFile(PUB78_FILE, (c) => m.set(c[0], c[5] ?? ""));
      pub78 = m;
    }
    if (avail.revocation) {
      const m = new Map<string, Revocation>();
      // EIN | Legal Name | DBA | Address | City | State | ZIP | Country | Exemption Type |
      // Revocation Date | Revocation Posting Date | Exemption Reinstatement Date
      await readPipeFile(REVOCATION_FILE, (c) =>
        m.set(c[0], { revocationDate: c[9] || undefined, reinstatementDate: c[11] || undefined }),
      );
      revocations = m;
    }
  })();
  return loading;
}

export async function pub78Lookup(ein: string): Promise<{ listed: boolean; codes?: string } | null> {
  await loadIrsData();
  if (!pub78) return null;
  const codes = pub78.get(ein);
  return codes === undefined ? { listed: false } : { listed: true, codes };
}

export async function revocationLookup(ein: string): Promise<Revocation | undefined | null> {
  await loadIrsData();
  if (!revocations) return null;
  return revocations.get(ein);
}
