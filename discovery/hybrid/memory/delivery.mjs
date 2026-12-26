import { hash } from "../store.mjs";
import { id, registerCase, rememberFact } from "./cases.mjs";
import { appendRevision, saveObservation } from "./ecosystem.mjs";
import { recordLead } from "./leads.mjs";

const spans = { rotation: 90, growth: 365 };
export function releaseFor(db, view) {
  const r = db.get(
    "SELECT * FROM releases WHERE json_extract(body,'$.view')=? ORDER BY rowid DESC LIMIT 1",
    view,
  );
  if (!r) return null;
  const x = JSON.parse(r.body);
  if (id(x) !== r.id) throw Error("release changed");
  return { ...x, id: r.id, committed: r.committed, decision: r.decision };
}
function schedule(db, decision, rows, basis, stamp) {
  for (const symbol of new Set(rows.map((x) => x.symbol)))
    for (const n of [5, 21, 63, 126, 252])
      db.run(
        "INSERT OR IGNORE INTO observations(decision,company,basis,sessions,start) VALUES(?,?,?,?,?)",
        decision,
        symbol,
        basis,
        n,
        stamp,
      );
}
function evidence(db, x, view, at) {
  const source = x.source ?? view.news.find((n) => n.url === x.sourceUrl);
  if (!source) throw Error("source missing");
  const refs = [
    rememberFact(
      db,
      "I",
      x.sourceUrl,
      {
        date: source.date,
        headline: source.headline,
        fact: source.fact,
        quote: source.quote,
        revision: source.revision,
        replaces: source.replacesUrl,
      },
      at,
    ),
  ];
  for (const { url, day, quote, fact } of x.evidence)
    refs.push(rememberFact(db, "I", url, { day, quote, fact }, at));
  const prior =
    (x.prior &&
      db.get("SELECT * FROM case_links WHERE id=? AND scope='I' AND symbol=?", x.prior, x.symbol)) ||
    db.get(
      "SELECT c.* FROM case_links c JOIN cycles y ON y.id=c.cycle WHERE c.scope='I' AND c.symbol=? AND c.product=? AND y.origin=? ORDER BY c.opened DESC LIMIT 1",
      x.symbol,
      x.product,
      x.origin,
    );
  const initial = prior?.opened ?? at;
  const reopen = !!(
    x.renewed &&
    prior &&
    db.get("SELECT origin FROM cycles WHERE id=?", prior.cycle).origin !== x.origin
  );
  const h = (name, state) => {
    const end = Date.parse(initial) + spans[name] * 86400000;
    const old =
      prior &&
      !reopen &&
      db.get(
        "SELECT body FROM case_versions WHERE link=? AND horizon=? ORDER BY seq DESC LIMIT 1",
        prior.id,
        name,
      );
    const last = old && JSON.parse(old.body);
    const newEvidence = last && refs.some((k) => !last.refs.includes(k));
    const expires = newEvidence || reopen ? Date.parse(at) + spans[name] * 86400000 : (last?.expires ?? end);
    return {
      state: Date.parse(at) >= expires ? "expired" : state,
      expires,
      refs,
      thesis: x[name],
      chain: x.chain,
      change: x.change,
      next: x.next,
      due: x.due,
      invalid: x.invalid,
      counter: x.counter,
      business: x.business,
      progress: x.progress,
    };
  };
  const rotation = h("rotation", x.shortState),
    growth = h("growth", x.longState);
  const renewed = reopen;
  const c = registerCase(
    db,
    "I",
    {
      ...x,
      prior: prior?.id,
      renewed,
      issuer: prior?.issuer ?? x.finance?.values?.current?.cik ?? x.symbol,
      rotation,
      growth,
    },
    at,
  );
  return { ...x, ...c, renewed, shortState: rotation.state, longState: growth.state };
}
export function commit(db, view, input, strategy, at = new Date().toISOString()) {
  if (
    input.view !== view.id ||
    input.cut !== view.cut ||
    ![input.received, view.recorded, view.cut].every((t) => Date.parse(t) <= Date.parse(at))
  )
    throw Error("wrong cutoff");
  return db.tx(() => {
    const old = releaseFor(db, view.id);
    if (old) return old;
    const manifest = { ...input, experiment: view.receipt.experiment, plan: strategy.plan };
    const inputs = id(manifest);
    db.run(
      "INSERT INTO input_sets VALUES(?,'I',?,?,?)",
      inputs,
      view.cut,
      input.received,
      JSON.stringify(manifest),
    );
    if (input.next) {
      for (const e of input.next.graph.updates) appendRevision(db, e, view.id, at);
      for (const o of input.next.observations) saveObservation(db, o, at);
    }
    const previous = releaseFor(db, view.prior ?? "")?.top ?? [];
    const sorted = input.cases
      .filter((x) => strategy.plan.enabled.includes(x.route))
      .sort((a, b) => id(a).localeCompare(id(b)));
    const cases = new Map();
    for (const x of sorted) {
      const key = id([x.symbol, x.origin, x.product, x.prior, x.renewed]);
      if (!cases.has(key)) cases.set(key, evidence(db, x, view, at));
    }
    const result = strategy.decide({
      cases: [...cases.values()],
      ...input.next,
      cut: input.next?.sealed ?? view.cut,
      previous: previous.map((x) => x.link),
    });
    const key = id([inputs, strategy.plan]);
    const { arms, ...out } = result;
    db.run(
      "INSERT INTO decisions VALUES(?,?,?,?,?,?)",
      key,
      inputs,
      at,
      strategy.plan.name,
      id(result),
      JSON.stringify(result),
    );
    if (input.next) {
      for (const x of result.ranked)
        recordLead(
          db,
          view.id,
          x.rank ? "selected" : "waiting",
          {
            symbol: x.symbol,
            origin: x.origin,
            theme: x.theme,
            reason: x.reason,
            pathVersions: x.pathVersions,
            verification: x.verification,
          },
          at,
          x.link,
        );
      for (const q of result.followups ?? []) db.queue(q.key, "field", "discovery-gap", q, 1);
    }
    const pending = previous
      .filter((x) => !result.ranked.some((y) => x.link === y.link))
      .map((x) => ({ symbol: x.symbol, next: x.next, due: x.due, link: x.link }));
    const record = {
      ...out,
      view: view.id,
      cut: view.cut,
      ...(input.next
        ? { sealed: input.next.sealed, delays: input.next.propagation, held: input.next.graph.held }
        : {}),
      findings: input.findings,
      excluded: input.excluded,
      pending,
      gaps: input.gaps,
      questions: input.questions.length,
    };
    db.run("INSERT INTO releases VALUES(?,?,?,?)", id(record), key, at, JSON.stringify(record));
    schedule(
      db,
      key,
      result.ranked.filter((x) => x.rank),
      "internal",
      at,
    );
    return releaseFor(db, view.id);
  });
}
export function delivered(db, r, html, status = "ok", at = new Date().toISOString()) {
  if (Date.parse(at) < Date.parse(r.committed)) throw Error("delivery before decision");
  db.tx(() => {
    db.run(
      "INSERT OR IGNORE INTO deliveries VALUES(?,?,?,?,?,?)",
      id([r.id, "local", at, status]),
      r.id,
      "local",
      at,
      status,
      status === "ok" ? hash(html) : null,
    );
    if (status === "ok") schedule(db, r.decision, r.top, "local", at);
  });
}
