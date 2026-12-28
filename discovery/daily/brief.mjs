import { createHash } from "node:crypto";
import { download, match, shareReads } from "../hybrid/documents.mjs";
import { ask, prompt } from "./ask.mjs";
import { allowed } from "./lanes.mjs";
import { clean, facts } from "./market.mjs";
import { rebutted, selected, studied, written } from "./shape.mjs";

const order = (round, x) =>
  createHash("sha256")
    .update(round + x)
    .digest("hex");

// One entry per company. The lane that proposed it is not passed on.
export function pool(round, rows) {
  const by = new Map();
  for (const r of rows.filter((r) => r.body.role === "candidate")) {
    const { role, link, evidence, ...claim } = r.body;
    const x = by.get(r.symbol) ?? { symbol: r.symbol, facts: r.facts, claims: [] };
    x.claims.push({ ...claim, evidence: evidence.filter((e) => e.basis === "inference" || allowed(e.url)) });
    by.set(r.symbol, x);
  }
  return [...by.values()].sort((a, b) => order(round, a.symbol).localeCompare(order(round, b.symbol)));
}

// A label, not a gate: does the quoted wording stand in the cited page?
export async function label(items, read = shareReads(download)) {
  return Promise.all(
    items.map(async (e) => {
      if (e.basis === "inference" || !allowed(e.url)) return { ...e, url: "", label: "추론" };
      try {
        const url = new URL(e.url);
        url.hash = "";
        const { pages } = await read(url, [url.hostname, url.hostname.replace(/^www\./, "")]);
        return match(pages, e.quote)
          ? { ...e, label: "원문 일치" }
          : { ...e, label: "미대조", note: "문구를 찾지 못함" };
      } catch (error) {
        return { ...e, label: "미대조", note: String(error.message).slice(0, 80) };
      }
    }),
  );
}

async function study(db, round, cut, pick, entry, io) {
  const rivals = pick.rivals.map(clean);
  const numbers = { [entry.symbol]: entry.facts, ...(await io.facts(rivals, cut).catch(() => ({}))) };
  const common = prompt("common", { cut });
  const report = await ask(
    db,
    round,
    `study:${entry.symbol}`,
    prompt("study", {
      common,
      symbol: entry.symbol,
      question: pick.question,
      claims: entry.claims,
      facts: numbers,
    }),
    studied,
    io,
  );
  const { evidence, ...thesis } = report;
  const against = await ask(
    db,
    round,
    `rebut:${entry.symbol}`,
    prompt("rebut", { common, symbol: entry.symbol, thesis: { ...thesis, evidence }, facts: numbers }),
    rebutted,
    io,
  ).catch(() => null);
  return { symbol: entry.symbol, facts: numbers, report, against };
}

export async function brief(db, round, cut, rows, context, options = {}) {
  const io = { facts, label, ...options };
  const saved = db.get("SELECT body FROM briefs WHERE round=?", round);
  if (saved) return JSON.parse(saved.body);
  const entries = pool(round, rows);
  const gaps = [];
  let chosen = { picks: [], others: [] },
    dossiers = [];
  if (entries.length) {
    chosen = await ask(db, round, "select", prompt("select", { cut, pool: entries }), selected, {
      ...io,
      web: false,
    });
    const jobs = chosen.picks
      .map((p) => [p, entries.find((e) => e.symbol === clean(p.symbol))])
      .filter(([, e]) => e)
      .slice(0, 6);
    const done = await Promise.allSettled(jobs.map(([p, e]) => study(db, round, cut, p, e, io)));
    done.forEach((d, i) => {
      if (d.status === "fulfilled") {
        dossiers.push(d.value);
        if (!d.value.against) gaps.push(`${d.value.symbol} 반론 조사 실패`);
      } else gaps.push(`${jobs[i][1].symbol} 기업 조사 실패`);
    });
  }
  // Number the evidence once, so that each sentence can point at what supports it.
  const flat = dossiers.flatMap((d) =>
    [...d.report.evidence, ...(d.against?.evidence ?? []).map((e) => ({ ...e, against: true }))].map((e) => ({
      ...e,
      symbol: d.symbol,
    })),
  );
  const evidence = (await io.label(flat)).map((e, i) => ({ id: `e${i + 1}`, ...e }));
  dossiers = dossiers.map(({ report, against, ...d }) => ({
    ...d,
    report: { ...report, evidence: undefined },
    against: against && { ...against, evidence: undefined },
    evidence: evidence
      .filter((e) => e.symbol === d.symbol)
      .map(({ id, text, label, day, url, against }) => ({ id, text, label, day, url, against })),
  }));
  const failed = !dossiers.length && gaps.length;
  const text = failed
    ? null
    : await ask(db, round, "write", prompt("write", { cut, context, dossiers }), written, {
        ...io,
        web: false,
      });
  const known = new Set(dossiers.map((d) => d.symbol));
  const body = {
    round,
    cut,
    gaps,
    failed: Boolean(failed),
    ...(text ?? { view: "", shift: "", briefs: [], held: [], empty: "기업 조사가 모두 실패했다." }),
    briefs: (text?.briefs ?? []).filter((b) => known.has(clean(b.symbol))).slice(0, 3),
    dossiers,
    evidence,
    chosen,
    considered: entries.length,
  };
  db.run("INSERT INTO briefs VALUES(?,?,?)", round, new Date().toISOString(), JSON.stringify(body));
  return body;
}
