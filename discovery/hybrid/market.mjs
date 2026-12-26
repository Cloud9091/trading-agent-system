import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dashboard, refreshDashboard } from "./dashboard/view.mjs";
import { render } from "./market/brief.mjs";
import { scan } from "./market/scan.mjs";
import { activeSignals, fromDaily, routeReviews, storeSignals } from "./market/signals.mjs";
import { daily } from "./market/track.mjs";
import { actions, collect } from "./market/view.mjs";
import { journal } from "./memory/journal.mjs";
import { hash, publish, root } from "./store.mjs";

process.umask(0o077);

import { prepareDecision } from "./market/decision.mjs";
import { enrich, prepareScan, scanContext } from "./market/discovery.mjs";
import { augment, expandContext } from "./market/expand.mjs";
import { snapshot } from "./market/followers.mjs";
import { researchGap } from "./market/gaps.mjs";
import { commit, delivered, releaseFor } from "./memory/delivery.mjs";
import { recordProposals } from "./memory/leads.mjs";
import { lab } from "./runtime/paths.mjs";
import { keep, read } from "./store.mjs";
import { localOptions, profile } from "./strategies/index.mjs";

const args = lab ? [lab === "replay" ? "--replay" : "--online"] : process.argv.slice(2);
if (args.length > 1 || args.some((x) => !["--online", "--replay"].includes(x)))
  throw Error("market.mjs [--online | --replay]");
const strategy = lab ? profile(localOptions()) : null;
const db = journal();
try {
  const cut = new Date().toISOString();
  let view = daily(db);
  let fresh = false;
  if (args.includes("--online") && view?.cut.slice(0, 10) !== cut.slice(0, 10)) {
    let result;
    if (lab) {
      const pending = "market/raw-" + cut.slice(0, 10) + ".json";
      result = read(pending);
      if (!result) {
        const input = snapshot(cut);
        let extra;
        if (strategy.plan.discoveryPlan) {
          augment(input, cut);
          extra = expandContext(db, input, cut, strategy.plan, scanContext(db, input, cut, strategy.plan));
        } else extra = await prepareScan(db, input, cut, strategy.plan);
        result = await scan(db, cut, view, undefined, extra);
        keep(pending, result);
      }
      if (strategy.plan.discoveryPlan) {
        recordProposals(db, result.cut, result.answer, result.receipt.at ?? new Date().toISOString());
        if (process.env.SCAN_ONLY === "1") {
          console.log("scan", result.receipt.usage);
          db.close();
          process.exit(0);
        }
      }
    } else result = await scan(db, cut, view);
    if (result.prior !== (view?.id ?? null)) throw Error("market history changed");
    const body = await collect(result, view, true);
    const id = hash(body);
    view = { ...body, id };
    const html = render(view);
    db.tx(() => {
      db.run(
        "INSERT INTO market_views VALUES(?,?,?,?,?,?)",
        id,
        body.cut.slice(0, 10),
        body.cut,
        body.recorded,
        body.prior,
        JSON.stringify(body),
      );
      for (const task of actions(view))
        db.run(
          "INSERT OR IGNORE INTO market_actions(id,view_id,kind,payload) VALUES(?,?,?,?)",
          task.id,
          id,
          task.kind,
          JSON.stringify(task.payload),
        );
    });
    const changed = storeSignals(db, fromDaily(view), view.recorded);
    routeReviews(
      db,
      activeSignals(db).filter((x) => changed.includes(x.id)),
    );
    publish(`market/${id}.html`, html);
    fresh = true;
  }
  if (!view) throw Error("No saved briefing. Run market.mjs --online first.");
  const html = render(view, existsSync(new URL("pulse.html", root)));
  // Materialize only P1 inputs. Review and risk requests remain private records.
  for (const task of db.all(
    "SELECT id,payload FROM market_actions WHERE view_id=? AND kind='research' AND status='ready'",
    view.id,
  )) {
    const incident = JSON.parse(task.payload).incident;
    const path = `market/requests/${task.id}.json`;
    if (incident && !existsSync(new URL(path, root))) publish(path, JSON.stringify(incident, null, 2));
  }
  const url = new URL("market.html", root);
  if (!existsSync(url) || readFileSync(url, "utf8") !== html) publish("market.html", html);
  console.log(
    fresh ? "created" : "replay",
    view.cut,
    "news",
    view.news.length,
    "calendar",
    view.calendar.length,
    "sectors",
    view.market.summary?.sectors.length ?? "unavailable",
    "feed",
    view.headlines?.entries.length ?? "unavailable",
    "macro",
    view.macro?.rows.length ?? "unavailable",
  );
  if (!lab) console.log(fileURLToPath(url));
  if (lab) {
    let r = releaseFor(db, view.id);
    if (!r) {
      const result = read("market/raw-" + view.cut.slice(0, 10) + ".json");
      if (!result || hash(result.prompt) !== view.promptHash) throw Error("Missing public scan");
      const name = "market/evidence-" + view.id + ".json";
      let input = read(name);
      if (!input) {
        if (lab !== "online") throw Error("No stored evidence for replay");
        if (strategy.plan.discoveryPlan) {
          const tape = augment(snapshot(view.cut), view.cut);
          const packet = await enrich(view, result.answer, tape);
          input = prepareDecision(db, view, result.answer, tape, packet, strategy.plan.discoveryPlan);
        } else input = await enrich(view, result.answer);
        keep(name, input);
      }
      r = commit(db, view, input, strategy);
    }
    const expected = dashboard(db, r.committed);
    const oldFile = new URL("dashboard.html", root);
    if (
      !existsSync(oldFile) ||
      readFileSync(oldFile, "utf8") !== expected ||
      !db.get("SELECT 1 FROM deliveries WHERE release=? AND status='ok' AND digest=?", r.id, hash(expected))
    ) {
      const preview = expected;
      try {
        if (!preview.includes("독립 조사")) throw Error("missing decision body");
        publish("dashboard.html", preview);
      } catch (e) {
        delivered(db, r, "", "failed");
        throw e;
      }
      delivered(db, r, preview);
    }
    if (lab === "online" && strategy.plan.discoveryPlan?.reviewBatches) await researchGap(db);
    console.log(fileURLToPath(oldFile));
    console.log(
      "independent",
      r.id,
      "selected",
      r.top.map((x) => x.symbol),
      "questions",
      r.questions,
    );
  } else if (fresh) refreshDashboard(db);
} finally {
  db.close();
}
