import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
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
export async function verify(c, online, allowed = domains, cut = new Date().toISOString().slice(0, 10)) {
  try {
    const url = new URL(c.url);
    url.hash = "";
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      url.port ||
      !allowed.some((d) => url.hostname === d || url.hostname.endsWith(`.${d}`))
    )
      return { status: "domain" };
    return await memo(["document", cut, url.href, c.quote], online, async () => {
      const result = await download(url, allowed);
      const at = match(result.pages, c.quote);
      return {
        status: at ? "match" : "not-found",
        at,
        url: result.url,
        kind: result.kind,
        digest: result.digest,
        checked: new Date().toISOString(),
      };
    });
  } catch (e) {
    return {
      status: "unavailable",
      reason: /^(HTTP \d+|domain|address|format|size|redirect|\w+Error|not cached: document)$/.test(e.message)
        ? e.message
        : "read failed",
    };
  }
}

export async function download(url, allowed = domains) {
  const processFile = fileURLToPath(new URL("./runtime/document.py", import.meta.url));
  const cmd = exec("python3", ["-I", processFile], {
    timeout: 55000,
    maxBuffer: 16000000,
    env: { PATH: "/opt/homebrew/bin:/usr/bin:/bin", TMPDIR: process.env.TMPDIR, HOME: process.env.HOME },
  });
  cmd.child.stdin.on("error", () => {});
  cmd.child.stdin.end(JSON.stringify({ url: url.href, allowed }));
  const { stdout } = await cmd;
  const result = JSON.parse(stdout);
  if (result.error) throw Error(result.error);
  return result;
}
