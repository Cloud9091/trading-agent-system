import { domains, verify } from "../documents.mjs";
import { cleanSources } from "./research.mjs";

const trusted = [
  ...domains,
  "gov",
  "apnews.com",
  "reuters.com",
  "cnbc.com",
  "ft.com",
  "ecb.europa.eu",
  "imf.org",
  "oecd.org",
  "gilead.com",
  "kiplinger.com",
  "businesswire.com",
  "globenewswire.com",
  "prnewswire.com",
];
export async function evidence(answer, cut, online) {
  const out = [];
  for (const s of cleanSources(answer, cut)) {
    const proof = await verify(s, online, trusted, cut.slice(0, 10));
    out.push({ ...s, proof });
  }
  return out;
}
