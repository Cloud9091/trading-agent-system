import { markDelivery, saveMarket } from "./memory/ideas.mjs";
import { isolate } from "./runtime/execution.mjs";

isolate();

import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { refreshDashboard } from "./dashboard/view.mjs";
import { render } from "./market/brief.mjs";
import { scan } from "./market/scan.mjs";
import { activeSignals, fromDaily, routeReviews, storeSignals } from "./market/signals.mjs";
import { daily } from "./market/track.mjs";
import { actions, collect } from "./market/view.mjs";
import { journal } from "./memory/journal.mjs";
import { hash, publish, root } from "./store.mjs";

process.umask(0o077);
const args = process.argv.slice(2);
if (args.length > 1 || args.some((x) => !["--online", "--replay"].includes(x)))
  throw Error("market.mjs [--online | --replay]");
const db = journal();
try {
  const cut = new Date().toISOString();
  let view = daily(db);
  let fresh = false;
  if (args.includes("--online") && view?.cut.slice(0, 10) !== cut.slice(0, 10)) {
    const result = await scan(db, cut, view);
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
  const decision = view.selection && saveMarket(db, view);
  const html = render(view, existsSync(new URL("pulse.html", root)));
  // Materialize only P1 inputs. Review and risk requests remain private records.
  for (const task of db.all(
    "SELECT id,payload FROM market_actions WHERE view_id=? AND kind='research' AND status='ready'",
    view.id,
  )) {
    // Local questions and broker lineage remain in the isolated journal.
    const { incident } = JSON.parse(task.payload);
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
    view.market.summary?.sectors.length,
    "feed",
    view.headlines?.entries.length,
    "macro",
    view.macro?.rows.length,
  );
  console.log(fileURLToPath(url));
  if (decision) markDelivery(db, decision, "local-market", new Date().toISOString(), html);
  if (fresh) refreshDashboard(db);
} finally {
  db.close();
}
