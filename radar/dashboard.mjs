import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { leadership } from "./flow.mjs";
import { evaluate } from "./grade.mjs";
import { symbols } from "./prices.mjs";
import { registry } from "./registry.mjs";
import { dashboardShadow } from "./shadow/live.mjs";
import { history, state } from "./store.mjs";
export function render(db, id, cfg, m, results, isPublic = process.argv.includes("--public")) {
  const data = {
    id,
    date: m.date,
    created: new Date().toISOString(),
    ...results,
    v2: results.forecast && cfg.v2?.enabled ? registry(db, id, m, cfg) : null,
    flow: results.rotation ? leadership(m, results.rotation.rows) : null,
    extras: Object.fromEntries(
      Object.entries(results).filter(
        ([k]) => !["rotation", "ideas", "allocation", "changes", "brief", "forecast"].includes(k),
      ),
    ),
    missing: symbols.filter((s) => !m.prices[s]?.[m.date]),
    weekly: history(db, id, "weekly")[0],
    ai: history(db, id, "ai"),
    attempt: history(db, id, "attempt")[0],
    grades: evaluate(db, id, m, cfg.calendar?.horizons ?? []),
  };
  if (id === "rotation") {
    try {
      data.shadow = dashboardShadow(db, m, isPublic);
    } catch (e) {
      console.error("shadow dashboard unavailable", e.message);
    }
  }
  if (isPublic) {
    delete data.weekly;
    delete data.attempt;
    data.extras = {};
    if (data.v2) delete data.v2.ledger;
    data.ai = data.ai
      .filter((a) => a.complete)
      .map(({ period, model, text, complete }) => ({ period, model, text, complete }));
  }
  const template = readFileSync(new URL("page.html", import.meta.url), "utf8");
  const path = `${state + id + (isPublic ? "-public" : "")}.html`;
  const tmp = `${path}.${process.pid}`;
  writeFileSync(
    tmp,
    template
      .replace(
        "<header>",
        !isPublic && id === "rotation"
          ? '<header><a href="operations.html" style="order:3;color:#007066;font-weight:650">시스템 운영 ↗</a>'
          : "<header>",
      )
      .replace("/*CSS*/", () => readFileSync(new URL("ui.css", import.meta.url), "utf8"))
      .replace("/*UI*/", () =>
        ["maps.js", "future.js", "shadow/ui.js", "ui.js"]
          .map((f) => readFileSync(new URL(f, import.meta.url), "utf8"))
          .join("\n"),
      )
      .replace("__RADAR_DATA__", () => JSON.stringify(data).replaceAll("<", "\\u003c")),
  );
  renameSync(tmp, path);
  console.log(path);
  return path;
}
