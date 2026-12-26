import { blocked } from "../experts/analysis.mjs";
import { peerCandidates } from "./universe.mjs";
export function collectLeads(input, past, _plan, cut) {
  const all = [],
    seen = new Set();
  for (const a of [...input.articles].sort((a, b) => b.observed.localeCompare(a.observed))) {
    const k = a.title.toLowerCase().replace(/[^\p{L}\d]/gu, "");
    if (
      !k ||
      seen.has(k) ||
      blocked(a, { sources: [] }) ||
      !/^https:\/\/[^/@]+\//.test(a.url) ||
      ![a.time, a.observed, a.available].every((t) => Date.parse(t) <= Date.parse(cut)) ||
      Date.parse(cut) - Date.parse(a.time) > 604800000
    )
      continue;
    seen.add(k);
    all.push({ title: a.title, url: a.url, at: a.time, symbols: a.symbols ?? [] });
  }
  return {
    theme: input.routes,
    industry: peerCandidates(input, cut),
    publicEvent: all,
    recheck: past.questions ?? [],
  };
}
export function alternate(lists, n, key) {
  if (n <= 0) return [];
  const out = [],
    used = new Set();
  for (let i = 0; lists.some((a) => a.length > i); i++)
    for (const list of lists) {
      const x = list[i];
      if (x && key(x) && !used.has(key(x))) {
        used.add(key(x));
        out.push(x);
        if (out.length >= n) return out;
      }
    }
  return out;
}
export function selectHints(all, plan) {
  const allowed = (k) => (plan.sources.includes(k) ? (all[k] ?? []) : []);
  const recent = allowed("publicEvent");
  return {
    themes: alternate([allowed("industry"), allowed("theme")], plan.peerHints, (x) => x.follower),
    news: alternate(
      [recent.filter((x) => !x.symbols.length), recent.filter((x) => x.symbols.length)],
      plan.newsHints,
      (x) => x.title,
    ),
    recheck: allowed("recheck").slice(0, 6),
  };
}
