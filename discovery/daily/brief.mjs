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

// Choose without the web and study each pick. Companies already picked elsewhere are left out.
async function compare(db, round, cut, lane, entries, max, io) {
  const none = { picks: [], others: [] };
  if (!entries.length) return { chosen: none, jobs: [] };
  const chosen = await ask(
    db,
    round,
    lane,
    prompt("select", { cut, max: String(max), pool: entries }),
    selected,
    {
      ...io,
      web: false,
    },
  );
  const jobs = chosen.picks
    .map((p) => [p, entries.find((e) => e.symbol === clean(p.symbol))])
    .filter(([, e], i, all) => e && all.findIndex(([, x]) => x === e) === i)
    .slice(0, max);
  return { chosen, jobs };
}
async function studies(db, round, cut, jobs, io) {
  const done = await Promise.allSettled(jobs.map(([p, e]) => study(db, round, cut, p, e, io)));
  const dossiers = [],
    gaps = [];
  done.forEach((d, i) => {
    const [, entry] = jobs[i];
    if (d.status === "fulfilled") {
      dossiers.push({ ...d.value, claims: entry.claims });
      if (!d.value.against) gaps.push(`${entry.symbol} 반론 조사 실패`);
    } else gaps.push(`${entry.symbol} 기업 조사 실패`);
  });
  return { dossiers, gaps };
}

// When and why a company was last introduced to the reader. Only the writer sees it.
export function introduced(db, round) {
  const out = new Map();
  for (const { body } of db.all("SELECT body FROM briefs WHERE round<? ORDER BY round", round)) {
    const b = JSON.parse(body);
    for (const x of b.briefs) {
      const symbol = clean(x.symbol);
      const plain = (text) => text.replace(/\s*\[e\d+(\s*,\s*e\d+)*\]/g, "");
      out.set(symbol, {
        times: (out.get(symbol)?.times ?? 0) + 1,
        last: b.cut,
        title: plain(x.title),
        change: plain(x.change),
        invalid: plain(x.invalid),
      });
    }
  }
  return out;
}

// `context` holds the day's changes, the standing stories and the market lane's causes, sources included.
export async function brief(db, round, cut, rows, context, options = {}) {
  const io = { facts, label, ...options };
  const saved = db.get("SELECT body FROM briefs WHERE round=?", round);
  if (saved) return JSON.parse(saved.body);
  const own = pool(
    round,
    rows.filter((r) => r.lane === "explore" || r.lane === "story"),
  );
  const first = await compare(db, round, cut, "select", own, 6, io);
  // The market lane has its own places, so it can never push out a company of the other two.
  const taken = new Set(first.jobs.map(([, e]) => e.symbol));
  const market = pool(
    round,
    rows.filter((r) => r.lane === "market"),
  );
  const left = market.filter((e) => !taken.has(e.symbol));
  const gaps = [];
  const working = studies(db, round, cut, first.jobs, io);
  const second = await compare(db, round, cut, "select:market", left, 3, io).catch(() => {
    gaps.push("시장 역추적 선택 실패");
    return { chosen: { picks: [], others: [] }, jobs: [] };
  });
  const [a, c] = await Promise.all([working, studies(db, round, cut, second.jobs, io)]);
  gaps.push(...a.gaps, ...c.gaps);
  const extra = new Set(c.dossiers.map((d) => d.symbol));

  // Number every source once: the company studies, the claims that led to them, and the day's context.
  const strip = (e) => ({ text: e.text, basis: e.basis, url: e.url, quote: e.quote, day: e.day });
  const parts = [
    ...[...a.dossiers, ...c.dossiers].map((d) => {
      const list = [
        ...d.report.evidence.map(strip),
        ...(d.against?.evidence ?? []).map((e) => ({ ...strip(e), against: true })),
      ];
      const known = new Set(list.map((e) => e.url + e.quote));
      const led = d.claims.flatMap((x) => x.evidence).filter((e) => e.url && !known.has(e.url + e.quote));
      return {
        key: d.symbol,
        list: [...list, ...new Map(led.map((e) => [e.url + e.quote, strip(e)])).values()],
      };
    }),
    ...Object.entries(context).flatMap(([kind, items]) =>
      items.map((x, i) => ({ key: `${kind}:${i}`, list: (x.evidence ?? []).map(strip) })),
    ),
  ];
  const flat = parts.flatMap(({ key, list }) => list.map((e) => ({ ...e, key })));
  const evidence = (await io.label(flat)).map((e, i) => ({ id: `e${i + 1}`, ...e }));
  const of = (key) =>
    evidence
      .filter((e) => e.key === key)
      .map(({ id, text, label, day, url, against }) => ({ id, text, label, day, url, against }));
  const past = introduced(db, round);
  const dossiers = [...a.dossiers, ...c.dossiers].map(({ report, against, claims, ...d }) => ({
    ...d,
    ...(past.has(d.symbol) && { before: past.get(d.symbol) }),
    report: { ...report, evidence: undefined },
    against: against && { ...against, evidence: undefined },
    evidence: of(d.symbol),
  }));
  const whole = Object.fromEntries(
    Object.entries(context).map(([kind, items]) => [
      kind,
      items.map((x, i) => ({ ...x, evidence: of(`${kind}:${i}`) })),
    ]),
  );
  const compose = (lane, view, list) =>
    ask(db, round, lane, prompt("write", { cut, context: view, dossiers: list }), written, {
      ...io,
      web: false,
    }).then((text) => {
      const known = new Set(list.map((d) => d.symbol));
      const briefs = text.briefs.filter((b) => known.has(clean(b.symbol))).slice(0, 3);
      const shown = new Set(briefs.map((b) => clean(b.symbol)));
      const watching = text.watching.filter((w) => known.has(clean(w.symbol)) && !shown.has(clean(w.symbol)));
      return { ...text, briefs, watching };
    });
  const failed = !dossiers.length && gaps.length > 0;
  const { moves, ...without } = whole;
  const [text, base] = failed
    ? [null, null]
    : await Promise.all([
        compose("write", whole, dossiers),
        // The same round as if the market lane had not run. Only for the comparison.
        options.trial && moves
          ? compose(
              "write:base",
              without,
              dossiers.filter((d) => !extra.has(d.symbol)),
            )
          : null,
      ]);
  const body = {
    round,
    cut,
    gaps,
    failed,
    ...(text ?? {
      view: "",
      shift: "",
      briefs: [],
      watching: [],
      held: [],
      empty: "기업 조사가 모두 실패했다.",
    }),
    base,
    context: whole,
    dossiers: dossiers.map((d) => ({ ...d, extra: extra.has(d.symbol) })),
    evidence,
    chosen: {
      picks: [...first.chosen.picks, ...second.chosen.picks],
      others: [...first.chosen.others, ...second.chosen.others],
    },
    considered: new Set([...own, ...market].map((e) => e.symbol)).size,
  };
  db.run("INSERT INTO briefs VALUES(?,?,?)", round, new Date().toISOString(), JSON.stringify(body));
  return body;
}
