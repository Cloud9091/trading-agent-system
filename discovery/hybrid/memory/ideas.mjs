import { evidenceState } from "../market/verification.mjs";
import { hash } from "../store.mjs";
import { reviewLocal } from "./discovery.mjs";
export function saveDecision(db, packet, { source, cut, recorded, input, receipt, strategy = "g15-l1" }) {
  if (!(Date.parse(recorded) >= Date.parse(cut))) throw Error("invalid decision clock");
  const inputKey = hash(input),
    run = hash([source, strategy, inputKey]);
  const write = () => {
    const fresh = db.run(
      "INSERT OR IGNORE INTO idea_runs VALUES(?,?,?,?,?,?,?)",
      run,
      source,
      strategy,
      inputKey,
      cut,
      recorded,
      JSON.stringify(receipt ?? {}),
    ).changes;
    if (!fresh) return run;
    for (const x of packet.ideas) {
      db.run(
        "INSERT INTO idea_choices VALUES(?,?,?,?,?,?,?,?)",
        run,
        x.id,
        x.symbol,
        x.product,
        x.horizon,
        x.role,
        x.reason,
        JSON.stringify({ ...x, comparison: packet.comparisons.find((c) => c.id === x.id) }),
      );
      for (const e of x.verification.evidence)
        db.run("INSERT OR IGNORE INTO idea_refs VALUES(?,?,?,?)", run, x.id, hash(e), JSON.stringify(e));
    }
    schedule(db, run, "internal", recorded);
    return run;
  };
  return db.tx(write);
}
function schedule(db, run, basis, at) {
  for (const n of [5, 21, 63, 126, 252])
    db.run(
      `INSERT OR IGNORE INTO idea_outcomes(run,identity,basis,sessions,start)
 SELECT run,identity,?,?,? FROM idea_choices WHERE run=? AND role='candidate'`,
      basis,
      n,
      at,
      run,
    );
}
export function markDelivery(db, run, channel, at, html) {
  if (!html?.trim()) throw Error("empty delivery");
  return db.tx(() => {
    const row = db.get("SELECT recorded FROM idea_runs WHERE id=?", run);
    if (!row || !(Date.parse(at) >= Date.parse(row.recorded))) throw Error("invalid delivery clock");
    if (db.run("INSERT OR IGNORE INTO idea_delivery VALUES(?,?,?,?)", run, channel, at, hash(html)).changes)
      schedule(db, run, channel, at);
  });
}

// A changed reading of the evidence is a new version of the judgment, also on the same day.
// Retry times and broker ranks are not a part of it. Records without a contract keep their key.
function researchInput(c) {
  const plan = c.expansion ? [c.expansion.digest] : [];
  if (!c.contract)
    return [
      ...plan,
      c.event,
      c.cut,
      c.rounds.map((x) => [x.answer, x.receipt.experiment, x.receipt.at]),
      c.critic?.answer,
    ];
  return [
    c.contract,
    ...plan,
    c.event,
    c.cut,
    c.rounds.map((x) => [x.answer, x.receipt.experiment]),
    evidenceState(c.selection),
    c.critic?.answer ?? null,
  ];
}
export function saveResearch(db, c, recorded) {
  const run = saveDecision(db, c.selection, {
    ...(c.expansion ? { strategy: "g15-l2" } : {}),
    source: "research",
    cut: c.cut,
    recorded,
    input: researchInput(c),
    receipt: {
      rounds: c.rounds.map((r) => r.receipt),
      review: c.critic?.receipt,
      reviewStats: c.selection.reviewStats,
      gaps: c.gaps,
    },
  });
  if (c.expansion?.id) {
    db.run("INSERT OR IGNORE INTO discovery_links VALUES(?,?)", run, c.expansion.id);
    const review = reviewLocal(db, c.expansion.id, c.selection, recorded);
    db.run(
      "INSERT OR IGNORE INTO discovery_reviews VALUES(?,?,?,?)",
      run,
      c.expansion.id,
      hash(review),
      JSON.stringify(review),
    );
  }
  return run;
}
export function saveMarket(db, view) {
  return saveDecision(db, view.selection, {
    source: "market",
    cut: view.cut,
    recorded: view.recorded,
    input: view.id,
    receipt: view.receipt,
  });
}
