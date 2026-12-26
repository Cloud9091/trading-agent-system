import { fileURLToPath } from "node:url";
import { batch } from "./batch.mjs";
import {
  digest,
  extra,
  fact,
  knowledge,
  later,
  matches,
  numbers,
  routeId,
  searchClues,
  subject,
} from "./evidence.ts";
import { originals } from "./library.ts";
import { model } from "./model.mjs";
import { challenge, critic } from "./review.ts";
import { dataSource } from "./source.mjs";
import { entries, remember } from "./store.ts";
export async function investigate(online = false) {
  const base = await batch();
  const { end, selected, config, paths } = base;
  const llm = model(config, paths, online);
  const data = dataSource(null, false);
  const memory = new Map();
  for (const f of [...originals, ...entries("facts"), ...entries("inbox")]) {
    const x = fact.parse(f);
    if (memory.has(x.id) && JSON.stringify(memory.get(x.id)) !== JSON.stringify(x))
      throw Error("conflicting fact");
    memory.set(x.id, x);
  }
  const studies = [];
  for (const s of selected) {
    const { r, key } = s;
    const a = await data.news(r.query, end),
      b = await data.news(r.counterQuery, end);
    const news = searchClues([...(a ?? []), ...(b ?? [])], r, end);
    const found = extra(news, r);
    const firms = r.firms.slice(0, 2);
    if (found) firms.push({ symbol: found, role: "discovered" });
    const gathered = [];
    const companies = [];
    for (const { symbol, role } of firms) {
      const f = await data.filing(symbol, end);
      const raw = await data.financial(symbol, end);
      const financial = numbers(raw, end, f?.cik);
      const hits = f ? matches(f, r, end) : [];
      for (const term of hits) {
        if (Date.parse(later(f.time, 480)) <= Date.parse(end)) continue;
        // A later database snapshot cannot date a keyword observation back to an earlier input.
        gathered.push(
          digest({
            subject: subject(term),
            issuer: symbol,
            relation: "business",
            polarity: "clue",
            available: end,
            observed: data.observed(f),
            expiry: later(f.time, 480),
            origin: f.accession,
            direct: false,
            detail: `10-K 사업 설명에 관련 용어 등장 · ${term}`,
            url: f.url,
            replaces: null,
            window: "both",
          }),
        );
      }
      companies.push({
        symbol,
        role,
        financial,
        hits,
        filing: f ? { url: f.url, time: f.time, partial: f.partial, accession: f.accession } : null,
      });
    }
    for (const n of news) {
      gathered.push(
        digest({
          subject: routeId(key),
          issuer: null,
          relation: "mention",
          polarity: "clue",
          available: n.available,
          observed: data.observed(a?.some((x) => x.story === n.story) ? a : b),
          expiry: later(n.available, 90),
          origin: n.story,
          direct: false,
          detail: "뉴스 검색 단서",
          url: n.url,
          replaces: null,
          window: "both",
        }),
      );
    }
    for (const x of gathered) {
      remember("facts", x);
      memory.set(x.id, x);
    }
    const same = knowledge([...memory.values()], r, end);
    const contracts = same.filter((x) => x.relation === "orders" && x.direct && x.polarity === "supports");
    const signals = {
      filings: companies.filter((c) => c.filing).length,
      mentions: companies.filter((c) => c.hits.length).length,
      profitUp: companies.filter((c) => c.financial?.marginChange > 0).length,
      profitDown: companies.filter((c) => c.financial?.marginChange < 0).length,
      commercial: new Set(contracts.map((x) => x.origin)).size,
      news: news.length,
    };
    studies.push({ ...s, companies, news, signals, contracts });
  }
  const jobs = [...studies];
  async function worker() {
    while (jobs.length) {
      const s = jobs.shift();
      try {
        s.review = await llm.ask("counter", challenge(s.card.x, s.r, s.signals), critic);
      } catch (e) {
        s.error = e.issues ? "invalid" : e.message.slice(0, 60);
      }
    }
  }
  await Promise.all([worker(), worker()]);
  return { base, studies, memory: [...memory.values()], source: data.stats(), usage: llm.stats() };
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.umask(0o077);
  const r = await investigate(process.argv.includes("--online"));
  for (const s of r.studies)
    console.log(s.r.topic, s.review?.answer.verdict ?? s.error, s.signals.mentions, s.signals.news);
  console.log(r.usage);
  if (r.studies.some((s) => s.error)) process.exitCode = 1;
}
