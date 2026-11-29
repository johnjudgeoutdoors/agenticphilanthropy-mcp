// Fetch a public web page safely on behalf of a tool call.
// - http and https only, standard ports only
// - every resolved address is checked at connect time, so private, loopback,
//   link-local and metadata addresses are refused even after a redirect or a DNS change
// - size, time and redirect limits
// Set ALLOW_PRIVATE_FETCH=1 only for local tests.

import http from "node:http";
import https from "node:https";
import dns from "node:dns";
import net from "node:net";

const MAX_BYTES = 2_000_000;
const TIMEOUT_MS = 8_000;
const MAX_REDIRECTS = 3;
const UA = "AgenticPhilanthropyBot/0.2 (+https://agenticphilanthropy.com; visibility check)";

export interface FetchResult {
  url: string; // final URL after redirects
  status: number;
  contentType: string;
  body: string;
  truncated: boolean;
}

export function isPrivateAddress(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    return (
      a === 0 || a === 10 || a === 127 ||
      (a === 100 && b >= 64 && b <= 127) || // carrier-grade NAT
      (a === 169 && b === 254) || // link-local and cloud metadata
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 192 && b === 0) ||
      (a === 198 && (b === 18 || b === 19)) ||
      a >= 224
    );
  }
  const v = ip.toLowerCase();
  if (v === "::" || v === "::1") return true;
  if (v.startsWith("::ffff:")) return isPrivateAddress(v.slice(7));
  return /^(fc|fd|fe8|fe9|fea|feb|ff)/.test(v);
}

const allowPrivate = () => process.env.ALLOW_PRIVATE_FETCH === "1";

const safeLookup: net.LookupFunction = (hostname, options, callback) => {
  dns.lookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err, "", 0);
    const list = addresses as dns.LookupAddress[];
    const bad = list.find((a) => isPrivateAddress(a.address));
    if (bad && !allowPrivate()) {
      return callback(Object.assign(new Error(`Refused to fetch a private network address (${hostname})`), { code: "EPRIVATE" }), "", 0);
    }
    if ((options as dns.LookupOptions).all) return (callback as any)(null, list);
    callback(null, list[0].address, list[0].family);
  });
};

function checkUrl(raw: string): URL {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw new Error(`Not a valid URL: ${raw}`);
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") throw new Error("Only http and https URLs can be checked.");
  if (u.port && !["80", "443"].includes(u.port) && !allowPrivate()) throw new Error("Only standard web ports can be checked.");
  if (u.username || u.password) throw new Error("URLs with credentials cannot be checked.");
  if (net.isIP(u.hostname.replace(/^\[|\]$/g, "")) && isPrivateAddress(u.hostname.replace(/^\[|\]$/g, "")) && !allowPrivate()) {
    throw new Error("Refused to fetch a private network address.");
  }
  return u;
}

function requestOnce(u: URL): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: string; truncated: boolean }> {
  const mod = u.protocol === "https:" ? https : http;
  return new Promise((resolve, reject) => {
    const req = mod.request(
      u,
      {
        method: "GET",
        lookup: safeLookup,
        timeout: TIMEOUT_MS,
        headers: { "user-agent": UA, accept: "text/html,text/plain,application/json;q=0.9,*/*;q=0.5", "accept-encoding": "identity" },
      },
      (res) => {
        const chunks: Buffer[] = [];
        let size = 0;
        let truncated = false;
        res.on("data", (c: Buffer) => {
          if (truncated) return;
          size += c.length;
          if (size > MAX_BYTES) {
            truncated = true;
            chunks.push(c.subarray(0, c.length - (size - MAX_BYTES)));
            res.destroy();
            resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks).toString("utf8"), truncated });
            return;
          }
          chunks.push(c);
        });
        res.on("end", () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(chunks).toString("utf8"), truncated }));
        res.on("error", reject);
      },
    );
    req.on("timeout", () => req.destroy(new Error("The site took too long to respond.")));
    req.on("error", reject);
    req.end();
  });
}

export async function safeFetch(raw: string): Promise<FetchResult> {
  let u = checkUrl(raw);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const r = await requestOnce(u);
    if (r.status >= 300 && r.status < 400 && r.headers.location) {
      u = checkUrl(new URL(r.headers.location, u).href);
      continue;
    }
    return { url: u.href, status: r.status, contentType: String(r.headers["content-type"] ?? ""), body: r.body, truncated: r.truncated };
  }
  throw new Error("Too many redirects.");
}
