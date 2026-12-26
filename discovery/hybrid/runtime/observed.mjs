// Rerun from the persisted PUBLIC evidence without the original decisions, users or keys.

import { DatabaseSync } from "node:sqlite";
import { dashboard } from "../dashboard/view.mjs";
import { prepareDecision } from "../market/decision.mjs";
import { enrich, prepareScan } from "../market/discovery.mjs";
import { augment } from "../market/expand.mjs";
import { snapshot } from "../market/followers.mjs";
import { questions } from "../market/questions.mjs";
import { fromDaily, storeSignals } from "../market/signals.mjs";
import { daily } from "../market/track.mjs";
import { actions } from "../market/view.mjs";
import { id } from "../memory/cases.mjs";
import { commit, delivered } from "../memory/delivery.mjs";
import { journal } from "../memory/journal.mjs";
import { hash, publish, read } from "../store.mjs";
import { localOptions, profile } from "../strategies/index.mjs";
import { lab, rootURL } from "./paths.mjs";

if (lab !== "observed") throw Error("offline only");
const strategy = profile(localOptions());
const source = new DatabaseSync(new URL("watch.sqlite", rootURL), { readOnly: true });
const views = source.prepare("SELECT * FROM market_views ORDER BY cutoff").all();
const expected = new Map(
  source
    .prepare("SELECT body FROM releases")
    .all()
    .map((row) => {
      const r = JSON.parse(row.body);
      return [r.view, [r.top.map((x) => x.symbol), r.fieldCalls]];
    }),
);
source.close();
if (!views.length) throw Error("No saved public inputs");
const db = journal(":memory:");
try {
  for (const row of views) {
    const raw = read("market/raw-" + row.day + ".json");
    const input = read("market/evidence-" + row.id + ".json");
    if (!raw || !input || row.id !== hash(JSON.parse(row.body)) || hash(raw.prompt) !== input.prompt)
      throw Error("evidence mismatch");
    const tape = snapshot(row.cutoff);
    if (id(tape.meta) !== id(input.meta)) throw Error("unexpected input vintage");
    // These augmented questions are diagnosed after the fact, never fed into the saved AI response.
    if (input.next) augment(tape, row.cutoff);
    const extra = input.next
      ? { news: [], past: JSON.parse(raw.prompt.split("\n보조 관측 ").at(-1).split("\n")[0]).past }
      : await prepareScan(db, snapshot(row.cutoff), row.cutoff, strategy.plan);
    db.run(
      "INSERT INTO market_views VALUES(?,?,?,?,?,?)",
      row.id,
      row.day,
      row.cutoff,
      row.recorded,
      row.previous,
      row.body,
    );
    const view = daily(db);
    for (const x of actions(view))
      db.run(
        "INSERT OR IGNORE INTO market_actions(id,view_id,kind,payload) VALUES(?,?,?,?)",
        x.id,
        view.id,
        x.kind,
        JSON.stringify(x.payload),
      );
    storeSignals(db, fromDaily(view), row.recorded);
    const evidence = new Map();
    const values = new Map();
    for (const x of input.cases) {
      values.set(x.symbol, x.finance);
      evidence.set(x.sourceUrl, x.eventProof);
      for (const e of x.evidence) evidence.set(e.url, e.proof);
    }
    const recomputed = await enrich(view, raw.answer, tape, {
      groups: input.next?.options?.groupVersion ?? "themes-only",
      verify: async (x) => evidence.get(x.url) ?? { status: "unavailable" },
      finance: async (x) => {
        const f = values.get(x.symbol);
        return { ...f, at: f?.observed };
      },
    });
    if (
      id(recomputed.cases.map((c) => [c.symbol, c.price])) !== id(input.cases.map((c) => [c.symbol, c.price]))
    )
      throw Error("price or universe mismatched");
    const packet = { ...recomputed, received: input.received };
    // The first isolated run predated the event-date field in edge fingerprints.
    if (input.next && input.next.options.ecosystem.breadth === undefined)
      input.next.options.ecosystem.eventDate = false;
    const ready = input.next
      ? prepareDecision(db, view, raw.answer, tape, packet, input.next.options)
      : packet;
    const r = commit(db, view, ready, strategy, input.received);
    if (input.next && id([r.top.map((x) => x.symbol), r.fieldCalls]) !== id(expected.get(row.id)))
      throw Error("replay mismatch");
    const html = dashboard(db, r.committed);
    if (!html.includes("독립 조사") || r.top.some((x) => !html.includes(x.symbol)))
      throw Error("incomplete rendering");
    delivered(db, r, html, "ok", r.committed);
    const q = questions(input.questions, tape, view.cut);
    const nextQuestions = extra.news.map((q) => ({ title: q.title, clues: q.clues }));
    const results = {
      nextQuestions,
      diagnosticOnly: extra.coverage,
      reason: "공개 자료 고정 재생 · 실시간 조사와 별도",
      view: view.id,
      cut: view.cut,
      receipt: raw.receipt,
      suppliedByUser: [],
      priorCompanies: extra.past.length,
      universe: new Set(tape.groups.flatMap((x) => x.members)).size,
      groups: tape.groups.length,
      automaticHints: JSON.parse(raw.prompt.split("\n보조 관측 ").at(-1).split("\n")[0]),
      cases: r.ranked.map((x) => ({
        symbol: x.symbol,
        route: x.route,
        listed: tape.groups.some((g) => g.members.includes(x.symbol)),
        price: x.price,
        state: x.state,
        reason: x.reason,
      })),
      inputMeta: input.meta,
      top: r.top.map((x) => x.symbol),
      findings: r.findings,
      hypotheses: db.all("SELECT horizon,recorded FROM case_versions"),
      observationCount: db.get("SELECT count(*) n FROM observations").n,
      calls: db.get("SELECT count(*) n FROM calls").n,
      articleAudit: q,
    };
    publish("observed.html", html);
    publish("observed.json", JSON.stringify(results, null, 2));
    console.log(
      "recomputed",
      r.top.length,
      r.ranked.length,
      "cases, prior",
      extra.past.length,
      "additional model calls",
      results.calls,
      "questions",
      q.queue.length,
    );
  }
} finally {
  db.close();
}
