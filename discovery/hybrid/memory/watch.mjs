import { payloads } from "../../../specs/investing/contracts.ts";
import { hash } from "../../domain.ts";
import { context, day } from "./journal.mjs";
import { normalize, notice, observe, sourceId } from "./market.mjs";
export const spans = { rotation: 90, growth: 365 };
export const label = {
  inferred: "기준 유지",
  supported: "지지 추가",
  challenged: "약화",
  conflict: "근거 상충",
  stale: "재점검",
};
const plus = (s, d) => Date.parse(s) + d * 86400000;
export const paths = (db) => db.all("SELECT seed FROM paths ORDER BY rowid").map((r) => JSON.parse(r.seed));
export const history = (db, id) =>
  db.all("SELECT * FROM revisions WHERE path=? ORDER BY seq", id).map((x) => ({
    ...JSON.parse(x.snapshot),
    seq: x.seq,
    parent: x.parent,
    job: x.job,
    recorded: x.recorded,
  }));
export const sources = (db, id) =>
  db.all("SELECT doc FROM sources WHERE path=? ORDER BY rowid", id).map((x) => JSON.parse(x.doc));

export function seed(db, run, key) {
  let count = 0;
  db.tx(() => {
    for (const c of run.cases) {
      const first = c.rounds[0]?.answer,
        common = c.critic?.answer;
      if (!first || (!c.selection && !common)) continue;
      for (const f of c.firms) {
        const item = c.selection?.candidates.find(
          (x) => x.id === f.ideaId && x.symbol === f.symbol && x.product === f.keyword,
        );
        if (c.selection && !item) continue;
        const a = item
          ? {
              thesis: item.capture,
              question: item.trigger,
              rotation: item.remaining,
              invalid: item.invalid,
              growth:
                c.selection.growth.find((x) => x.symbol === f.symbol && x.product === f.keyword)?.capture ??
                "별도 가설 없음",
            }
          : first;
        const r = item
          ? {
              counter:
                item.review?.counter ??
                {
                  held: `판단 유보 · ${item.reviewState?.reason}`,
                  noNext: `${item.reviewState?.counter} · 확인 사항 미기재`,
                  notRun: `기업 반론 미실시 · ${item.reviewState?.reason}`,
                }[item.reviewState?.status] ??
                "기업 반론 미검토",
              next: item.review?.next || item.reviewState?.next || item.trigger,
              verdict: item.reason,
            }
          : common;
        // Issuer-wide theses remain in idea_choices and idea_outcomes. This legacy
        // product-only monitor must never run a filing search for an empty keyword.
        if (!f.keyword.trim()) continue;
        const issuer = f.values?.current.cik ?? f.symbol;
        const id = hash([c.event.url, issuer, normalize(f.keyword)]);
        const p = {
          id,
          issuer,
          product: f.keyword,
          symbol: f.symbol,
          opened: run.created,
          key,
          event: c.event,
          role: f.role,
          thesis: a.thesis,
          question: a.question,
          counter: r.counter,
          initial: r.verdict,
          next: r.next,
          invalid: a.invalid,
          rotation: a.rotation,
          growth: a.growth,
        };
        if (
          !db.run(
            "INSERT OR IGNORE INTO paths VALUES(?,?,?,?,?,?)",
            id,
            p.symbol,
            issuer,
            p.product,
            p.opened,
            JSON.stringify(p),
          ).changes
        )
          continue;
        const initial = {
          summary: r.verdict,
          next: r.next,
          edges: edges(p, [], run.created),
          reason: a.thesis,
        };
        db.run(
          "INSERT INTO revisions(path,job,recorded,snapshot) VALUES(?,?,?,?)",
          id,
          hash([key, id]),
          run.created,
          JSON.stringify(initial),
        );
        count++;
      }
    }
  });
  return count;
}

export function active(docs, at) {
  const known = docs.filter(
    (x) => x.day <= at.slice(0, 10) && Date.parse(x.observed) <= Date.parse(at) && !x.skip,
  );
  const replaced = new Set(known.map((d) => d.replaces));
  return known.filter((x) => !replaced.has(x.id) && !x.withdraw && (!x.until || x.until >= at.slice(0, 10)));
}
export function edges(p, docs, at) {
  const live = active(docs, at);
  return Object.fromEntries(
    Object.entries(spans).map(([h, days]) => {
      const valid = live.filter(
        (x) => ["supports", "challenges"].includes(x[h]) && plus(x.day, days) > Date.parse(at),
      );
      const counters = valid.filter((x) => x[h] === "challenges").map((x) => x.id);
      const reviewMs = Math.max(plus(p.opened, days), ...valid.map((x) => plus(x.day, days)));
      const state = counters.length
        ? counters.length === valid.length
          ? "challenged"
          : "conflict"
        : valid.length
          ? "supported"
          : reviewMs <= Date.parse(at)
            ? "stale"
            : "inferred";
      const edge = payloads["edge.assessed"].parse({
        edge: hash([p.id, h]),
        from: p.event.id,
        to: p.id,
        relation: p.product,
        direction: "positive",
        region: "US",
        validFrom: Date.parse(p.opened),
        validUntil: null,
        lagSessions: h === "rotation" ? 21 : 63,
        state,
        refs: [p.key, ...valid.map((x) => x.id)],
        counters,
        reviewMs,
      });
      return [h, edge];
    }),
  );
}
export function enqueue(db, raw, today = day()) {
  const n = notice.parse(raw);
  if (n.day > today || (n.until && n.until < n.day) || (n.withdraw && !n.replaces))
    throw Error("invalid date or correction");
  let added = 0;
  for (const p of paths(db)) {
    if (p.symbol !== n.symbol) continue;
    if (n.replaces) {
      const target = active(sources(db, p.id), `${today}T23:59:59.999Z`).find((x) => x.id === n.replaces);
      if (!target || target.day > n.day) continue;
    }
    added += db.queue(hash([p.id, sourceId(n)]), p.id, "notice", n, n.replaces ? 100 : 40);
  }
  return added;
}
function update(db, p, job, prior, doc, at) {
  if (history(db, p.id).at(-1).job !== prior.job) throw Error("stale revision");
  const docs = sources(db, p.id);
  if (doc) {
    if (doc.replaces && !active(docs, at).some((x) => x.id === doc.replaces)) return "superseded";
    if (docs.some((x) => x.digest === doc.digest && !doc.replaces)) return "duplicate";
    db.run(
      "INSERT INTO sources VALUES(?,?,?,?,?,?)",
      p.id,
      doc.id,
      doc.origin,
      doc.day,
      doc.observed,
      JSON.stringify(doc),
    );
    if (doc.skip) return doc.skip;
    docs.push(doc);
  }
  const current = edges(p, docs, at);
  const changed = Object.keys(spans).some((h) => hash(current[h]) !== hash(prior.edges[h]));
  if (!changed && !doc?.replaces) return "no change";
  const summary = Object.keys(spans)
    .map((h) => (h === "rotation" ? "단기 " : "장기 ") + label[current[h].state])
    .join(" · ");
  const reason = doc?.withdraw
    ? "근거 철회로 해당 자료 제외"
    : (doc?.reason ?? "근거 유효기간 경과 또는 검토 기한 도래");
  const next = doc?.withdraw || !doc ? p.next : doc.next;
  const snapshot = { summary, edges: current, reason, next, source: doc?.id ?? null };
  if (doc?.receipt?.usage) {
    const { input, output } = doc.receipt.usage;
    snapshot.research = payloads["research.completed"].parse({
      run: job,
      snapshot: hash([prior.job, doc.id]),
      role: "watch",
      claims: [{ statement: reason, kind: "inference", refs: [doc.id] }],
      counter: { statement: p.counter, kind: "inference", refs: [p.key] },
      next: Object.keys(spans).map((h) => ({
        id: hash([job, h]),
        field: next,
        op: "verified",
        value: true,
        unit: "review",
        source: "research",
        dueMs: current[h].reviewMs,
        whenFalse: "review",
        missing: "review",
      })),
      inputTokens: input,
      outputTokens: output,
    });
  }
  db.run(
    "INSERT INTO revisions(path,parent,job,recorded,snapshot) VALUES(?,?,?,?,?)",
    p.id,
    prior.seq,
    job,
    at,
    JSON.stringify(snapshot),
  );
  if (
    !doc ||
    doc.replaces ||
    Object.values(current).some((e) => ["challenged", "conflict", "stale"].includes(e.state))
  )
    db.queue(hash(["deep", p.id, job]), p.id, "deep", { job }, doc?.replaces ? 90 : 60);
  return summary;
}
export function expire(db, at = new Date().toISOString()) {
  for (const p of paths(db)) {
    const prior = history(db, p.id).at(-1);
    const current = edges(p, sources(db, p.id), at);
    if (Object.keys(spans).some((h) => hash(prior.edges[h]) !== hash(current[h])))
      db.tx(() => update(db, p, hash([prior.job, current]), prior, null, at));
  }
}
export async function drain(db, online, read = observe, clock = () => new Date().toISOString()) {
  const tasks = db.all(
    "SELECT id FROM jobs WHERE kind='notice' AND status IN ('ready','running','budget') ORDER BY priority DESC,json_extract(input,'$.day'),rowid",
  );
  for (const { id } of tasks) {
    const t = db.claim(id);
    if (!t) continue;
    const p = paths(db).find((x) => x.id === t.path);
    const prior = history(db, p.id).at(-1);
    try {
      const n = t.input;
      const doc = await context.run({ db, task: id }, () => read(p, prior, n, online));
      const result = db.finish(t, "done", null, () => update(db, p, id, prior, doc, clock()));
      console.log(n.day, p.symbol, result);
    } catch (e) {
      const reason = ["daily budget", "unsettled call"].includes(e.message)
        ? e.message
        : e.message.startsWith("not cached")
          ? "offline"
          : "source or model failed";
      const pending = db.get("SELECT 1 FROM calls WHERE task=? AND status!='ok'", id);
      db.finish(
        t,
        pending ? "unknown" : reason === "daily budget" || reason === "unsettled call" ? "budget" : "ready",
        reason,
      );
      console.error(t.input.day, reason, e.name);
    }
  }
}
