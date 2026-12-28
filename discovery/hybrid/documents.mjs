import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { secIdentity } from "./runtime/config.mjs";
import { memo } from "./store.mjs";

const exec = promisify(execFile);
export const domains = [
  "corning.com",
  "sec.gov",
  "microsoft.com",
  "arxiv.org",
  "federalreserve.gov",
  "ao-inc.com",
  "aoi.com",
  "att.com",
  "investor.fb.com",
  "about.fb.com",
  "meta.com",
  "azure.com",
  "github.com",
  "openai.com",
  "ieee.org",
  "nasa.gov",
  "nvidia.com",
  "ir.cisco.com",
  "broadcom.com",
  "salesforce.com",
  "adobe.com",
  "google.com",
  "ibm.com",
  "apple.com",
  "amazon.com",
  "usenix.org",
  "acm.org",
  "nature.com",
];
export function match(pages, quote) {
  const norm = (s) =>
    s
      .toLowerCase()
      .normalize("NFKC")
      .replace(/[-‐]\s*\n\s*/g, "")
      .replace(/(?<=\d)\.(?=\d)/g, "decimal")
      .replace(/[−-](?=\$?\d)/g, "minus")
      .replace(/[^\p{L}\p{N}%$]+/gu, " ")
      .trim();
  const q = norm(quote);
  if (q.length < 18 || q.split(" ").length < 4 || quote.length > 190) return null;
  for (const [i, s] of pages.entries()) {
    const plain = norm(s);
    const j = ` ${plain} `.indexOf(` ${q} `);
    if (j >= 0) return { page: i + 1, offset: j };
  }
  return null;
}
const within = (host, allowed) => allowed.some((d) => host === d || host.endsWith(`.${d}`));
// Whether this address may stand as company evidence. A wider news list does not grant that.
export function permitted(address, allowed = domains) {
  if (!URL.canParse(address)) return false;
  const url = new URL(address);
  return (
    url.protocol === "https:" && !url.username && !url.password && !url.port && within(url.hostname, allowed)
  );
}
const sec = (host) => within(host, ["sec.gov"]);
const reasons =
  /^(HTTP \d{3}( · SEC 식별 정보 미설정)?( · 추가 요청 중단)?|domain|address|format|size|redirect|timeout|connect|extract|\w+Error|not cached: document)$/;

// An access refusal or a rate limit is an answer. It is kept, not asked again or worked around.
export const refused = (reason) => /^HTTP (403|429)\b/.test(reason ?? "");

// Read one copy of a document per run. A failure is shared within the run and never saved.
// One host is asked one document at a time and no further one after it has refused.
export function shareReads(load = download) {
  const reads = new Map(),
    queues = new Map(),
    refusals = new Map();
  return (url, allowed = domains) => {
    const key = JSON.stringify([url.href, allowed]);
    if (reads.has(key)) return reads.get(key);
    const result = (queues.get(url.host) ?? Promise.resolve()).then(async () => {
      const reason = refusals.get(url.host);
      if (reason) throw Error(`${reason} · 추가 요청 중단`);
      try {
        return await load(url, allowed);
      } catch (e) {
        if (refused(e.message)) refusals.set(url.host, e.message);
        throw e;
      }
    });
    reads.set(key, result);
    queues.set(
      url.host,
      result.catch(() => {}),
    );
    return result;
  };
}
export async function verify(
  c,
  online,
  allowed = domains,
  cut = new Date().toISOString().slice(0, 10),
  read = download,
  // Set when quotations of one address came from different versions and are compared again together.
  version = "",
) {
  if (!permitted(c.url, allowed)) return { status: "domain" };
  const url = new URL(c.url);
  // The fragment is a reading position, not a part of the document address.
  const page = Number(/(?:^#|&)page=(\d{1,5})(?:&|$)/.exec(url.hash)?.[1]) || null;
  url.hash = "";
  try {
    const proof = await memo(
      ["document", cut, url.href, c.quote, ...(version ? [version] : [])],
      online,
      async () => {
        const result = await read(url, allowed);
        const at = match(result.pages, c.quote);
        return {
          status: at ? "match" : "not-found",
          at,
          url: result.url,
          kind: result.kind,
          digest: result.digest,
          checked: new Date().toISOString(),
        };
      },
    );
    return page ? { ...proof, citedPage: page } : proof;
  } catch (e) {
    return { status: "unavailable", reason: reasons.test(e.message) ? e.message : "read failed" };
  }
}

export async function download(url, allowed = domains) {
  const processFile = fileURLToPath(new URL("./runtime/document.py", import.meta.url));
  const identity = sec(url.hostname) ? secIdentity() : "";
  const cmd = exec("python3", ["-I", processFile], {
    timeout: 55000,
    maxBuffer: 16000000,
    env: { PATH: "/opt/homebrew/bin:/usr/bin:/bin", TMPDIR: process.env.TMPDIR, HOME: process.env.HOME },
  });
  cmd.child.stdin.on("error", () => {});
  cmd.child.stdin.end(JSON.stringify({ url: url.href, allowed, identity }));
  let stdout;
  try {
    ({ stdout } = await cmd);
  } catch (e) {
    throw Error(/MAXBUFFER/.test(e.code) ? "size" : e.killed ? "timeout" : "read failed");
  }
  const result = JSON.parse(stdout);
  if (result.error)
    throw Error(
      result.error === "HTTP 403" && sec(url.hostname) && !identity
        ? `${result.error} · SEC 식별 정보 미설정`
        : result.error,
    );
  return result;
}
